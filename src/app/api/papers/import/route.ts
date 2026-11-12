import { authEnabled, currentMember, requireAuthConfiguration } from "@/lib/auth/server";
import { importPaper } from "@/features/papers/import-paper";
import { tryImportSlot } from "@/lib/pdf/work-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  // Route handlers do not inherit Server Action origin checks.
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  let originHost: string | null = null;
  try { originHost = origin ? new URL(origin).host : null; } catch { /* Invalid origins are rejected. */ }
  if (!originHost || originHost !== host) return Response.json({ error: "请求来源无效，请刷新页面重试。" }, { status: 403 });
  try {
    requireAuthConfiguration();
    if (authEnabled() && !await currentMember()) return Response.json({ error: "登录已过期，请重新登录后导入。" }, { status: 401 });
  } catch {
    return Response.json({ error: "暂时无法验证登录状态，请稍后重试。" }, { status: 503 });
  }
  const releaseImport = tryImportSlot();
  if (!releaseImport) return Response.json({ error: "服务器正在处理另一篇论文，请稍后重试。" }, { status: 429, headers: { "Retry-After": "5" } });
  let input: File | string;
  try {
    const form = await request.formData();
    const file = form.get("file");
    const url = form.get("url");
    if (file instanceof File) input = file;
    else if (typeof url === "string" && url.trim()) input = url.trim();
    else {
      releaseImport();
      return Response.json({ error: "请选择 PDF 或填写论文链接。" }, { status: 400 });
    }
  } catch {
    releaseImport();
    return Response.json({ error: "无法接收上传文件，请确认文件不超过 50 MB。" }, { status: 400 });
  }
  const encoder = new TextEncoder();
  let disconnected = false;
  const stream = new ReadableStream({
    async start(controller) {
      const send = (value: object) => {
        if (!disconnected) {
          try { controller.enqueue(encoder.encode(JSON.stringify(value) + "\n")); }
          catch { disconnected = true; }
        }
      };
      // Keep long metadata/download operations alive through reverse proxies.
      const keepalive = setInterval(() => send({ type: "heartbeat" }), 15000);
      try {
        const result = await importPaper(input, (stage) => send({ type: "stage", stage }));
        send({ type: "done", result });
      } catch (error) {
        send({ type: "error", message: error instanceof Error ? error.message : "导入失败，请重试。" });
      } finally {
        clearInterval(keepalive);
        releaseImport();
        if (!disconnected) controller.close();
      }
    },
    cancel() { disconnected = true; },
  });
  return new Response(stream, { headers: {
    "Content-Type": "application/x-ndjson; charset=utf-8",
    "Cache-Control": "no-store, no-transform",
    "X-Accel-Buffering": "no",
  } });
}
