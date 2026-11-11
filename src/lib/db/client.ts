import { AsyncLocalStorage } from "node:async_hooks";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/schema";
import { authEnabled, createUserClient, requireAuthConfiguration } from "@/lib/auth/server";
import { cookies } from "next/headers";
import { COMPANION_SESSION_COOKIE, verifyCompanionToken } from "@/lib/auth/companion-session";

let cachedClient: SupabaseClient<Database> | null = null;
let lastJwtDiagnosticAt = 0;
const readState = new AsyncLocalStorage<{ stale: boolean }>();
const readCache = new Map<string, { body: string; contentType: string; contentRange: string | null; savedAt: number }>();
const READ_CACHE_MS = 5 * 60_000;
const READ_CACHE_MAX_BYTES = 8 * 1024 * 1024;

function pruneReadCache() {
  let total = 0;
  for (const [key, entry] of readCache) {
    if (Date.now() - entry.savedAt > READ_CACHE_MS) readCache.delete(key);
    else total += 2 * (key.length + entry.body.length);
  }
  while (readCache.size && (total > READ_CACHE_MAX_BYTES || readCache.size > 32)) {
    const key = readCache.keys().next().value!;
    const entry = readCache.get(key)!;
    total -= 2 * (key.length + entry.body.length);
    readCache.delete(key);
  }
}

export async function withDatabaseReadState<T>(load: () => Promise<T>): Promise<{ result: T; stale: boolean }> {
  const state = { stale: false };
  const result = await readState.run(state, async () => await load());
  return { result, stale: state.stale };
}

export async function tryDatabaseReadState<T>(load: () => Promise<T>): Promise<{ result: T; stale: boolean; unavailable?: never } | { unavailable: true; result?: never; stale?: never }> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await withDatabaseReadState(load);
    } catch (error) {
      const message = error instanceof Error
        ? `${error.name}: ${error.message} ${error.cause instanceof Error ? error.cause.message : ""}`
        : String(error);
      const transient = /JWT issued at future|PGRST303|fetch failed|ECONNRESET|ETIMEDOUT|UND_ERR|network/i.test(message);
      if (!transient) throw error;
      if (attempt === 2) return { unavailable: true };
      await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
    }
  }
  return { unavailable: true };
}

function staleResponse(key: string | null): Response | null {
  if (!key || !readState.getStore()) return null;
  const cached = readCache.get(key);
  if (!cached) return null;
  if (Date.now() - cached.savedAt > READ_CACHE_MS) {
    readCache.delete(key);
    return null;
  }
  readState.getStore()!.stale = true;
  const headers = new Headers({ "content-type": cached.contentType });
  if (cached.contentRange) headers.set("content-range", cached.contentRange);
  return new Response(cached.body, { status: 200, headers });
}

const retryDelays = [300, 700, 1500, 3000, 5000, 7000];

function describeJwtFailure(response: Response, input: RequestInfo | URL) {
  const now = Date.now();
  if (now - lastJwtDiagnosticAt < 60_000) return;
  lastJwtDiagnosticAt = now;
  const rawUrl = input instanceof Request ? input.url : String(input);
  const diagnostic = {
    path: new URL(rawUrl).pathname,
    status: response.status,
    localUtc: new Date(now).toISOString(),
    serverUtc: response.headers.get("date"),
    requestId: response.headers.get("x-request-id") ?? response.headers.get("x-supabase-request-id"),
    cfRay: response.headers.get("cf-ray"),
  };
  // Next.js 的开发错误浮层会把 console.error 当成未处理异常；缓存回退成功并非异常。
  process.stderr.write(`[Paperly] Supabase 读取重试后仍失败 ${JSON.stringify(diagnostic)}\n`);
}

const retryTransientJwtFetch: typeof fetch = async (input, init) => {
  const method = (
    init?.method ?? (input instanceof Request ? input.method : "GET")
  ).toUpperCase();
  const secretKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  // sb_secret_* 是 API key，不是 JWT；保留 apikey，但不要作为 Bearer 凭证发送。
  // 如果将来使用真正的用户会话 JWT，则不会触碰其 Authorization 头。
  const apiKeyOnly = Boolean(secretKey?.startsWith("sb_secret_") && headers.get("authorization") === `Bearer ${secretKey}`);
  if (apiKeyOnly) headers.delete("authorization");
  const requestInit = apiKeyOnly ? { ...init, headers } : init;
  const requestUrl = input instanceof Request ? input.url : String(input);
  const isDataRead = method === "GET" && requestUrl.startsWith(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/`) && headers.get("apikey") === secretKey && !headers.has("authorization");
  const cacheKey = isDataRead ? `${requestUrl}|${headers.get("accept") ?? ""}|${headers.get("accept-profile") ?? ""}|${headers.get("range") ?? ""}|${headers.get("prefer") ?? ""}` : null;

  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await fetch(input, requestInit);
    } catch (error) {
      // 已访问过的页面优先立即使用短期缓存，避免一次网络抖动把每次点击
      // 放大成多轮串联重试；未命中缓存的首次访问仍按下面的策略重试。
      const cached = staleResponse(cacheKey);
      if (cached) return cached;
      if (method !== "GET" || attempt >= 3 || init?.signal?.aborted) throw error;
      await new Promise((resolve) => setTimeout(resolve, retryDelays[attempt]));
      continue;
    }
    if (response.ok) {
      if (method !== "GET") readCache.clear();
      if (cacheKey && response.status === 200 && response.headers.get("content-type")?.includes("json") && Number(response.headers.get("content-length") || 0) < 1_500_000) {
        const body = await response.clone().text();
        if (body.length < 1_500_000) {
          readCache.set(cacheKey, { body, contentType: response.headers.get("content-type") ?? "application/json", contentRange: response.headers.get("content-range"), savedAt: Date.now() });
          pruneReadCache();
        }
      }
      return response;
    }
    if (method !== "GET") return response;

    const body = await response.clone().text();
    const jwtFuture = response.status === 401 && /"code"\s*:\s*"PGRST303"/.test(body) && body.includes("JWT issued at future");
    if (!jwtFuture && response.status !== 502 && response.status !== 503 && response.status !== 504) return response;
    const cached = staleResponse(cacheKey);
    if (cached) {
      if (jwtFuture) describeJwtFailure(response, input);
      return cached;
    }
    const lastAttempt = jwtFuture ? 6 : 3;
    if (attempt >= lastAttempt) {
      if (jwtFuture) describeJwtFailure(response, input);
      return response;
    }
    await new Promise((resolve) => setTimeout(resolve, retryDelays[attempt]));
  }
};

/** Request-scoped user client when Auth is enabled. Legacy admin access is local-dev only. */
export async function getServerClient(): Promise<SupabaseClient<Database>> {
  requireAuthConfiguration();
  if (authEnabled()) {
    const cookieStore = await cookies();
    const companionSession = await verifyCompanionToken(
      cookieStore.get(COMPANION_SESSION_COOKIE)?.value,
      "session",
    );
    if (companionSession) return getAdminClient();
    return createUserClient(retryTransientJwtFetch);
  }
  return getAdminClient();
}

/** Bypasses RLS. Restrict to offline migration and authorized background jobs. */
export function getAdminClient(): SupabaseClient<Database> {
  if (cachedClient) return cachedClient;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error(
      "Supabase 管理员环境变量未配置：需要 NEXT_PUBLIC_SUPABASE_URL 与 SUPABASE_SERVICE_ROLE_KEY",
    );
  }

  cachedClient = createClient(url, key, {
    auth: { persistSession: false },
    global: { fetch: retryTransientJwtFetch },
  });
  return cachedClient;
}
