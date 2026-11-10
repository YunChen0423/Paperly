import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
const require = createRequire(import.meta.url);
const { NextRequest, NextResponse } = require("next/server");
function load(path, stubs = {}) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } });
  const exports = {};
  new Function("require", "exports", outputText)((name) => stubs[name] ?? require(name), exports);
  return exports;
}
const previousEnv = { ...process.env };
try {
  process.env.NODE_ENV = "production";
  process.env.RENDER_EXTERNAL_URL = "https://paperly-7ck5.onrender.com";
  process.env.NEXT_PUBLIC_SITE_URL = "http://localhost:3000";
  const origin = load("../src/lib/companion-origin.ts");
  assert.equal(origin.companionOrigin("http://0.0.0.0:10000/api"), "https://paperly-7ck5.onrender.com");
  delete process.env.RENDER_EXTERNAL_URL;
  assert.throws(() => origin.companionOrigin("http://0.0.0.0:10000/api"));
  process.env.NEXT_PUBLIC_SITE_URL = "https://paperly-7ck5.onrender.com";
  assert.equal(origin.companionOrigin("http://0.0.0.0:10000/api"), "https://paperly-7ck5.onrender.com");
  const auth = { currentMember: async () => ({ id: "member" }), authEnabled: () => true,
    createUserClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: "member" } } }) } }) };
  const tokens = { COMPANION_SESSION_COOKIE: "session", createCompanionToken: async () => "signed-ticket",
    verifyCompanionToken: async (token) => token === "valid" ? { userId: "member" } : null };
  const stubs = { "next/server": { NextRequest, NextResponse }, "@/lib/companion-origin": origin,
    "@/lib/auth/server": auth, "@/lib/auth/companion-session": tokens };
  const session = load("../src/app/api/companion/session/route.ts", stubs);
  const links = await (await session.GET(new NextRequest("http://0.0.0.0:10000/api/companion/session?returnTo=/floating-reader/paper?native=1"))).json();
  assert.equal(new URL(links.url).origin, "https://paperly-7ck5.onrender.com");
  assert.equal(new URL(links.universalUrl).origin, "https://paperly-7ck5.onrender.com");
  const bootstrap = load("../src/app/companion/bootstrap/route.ts", stubs);
  for (const [ticket, path] of [["valid", "/floating-reader/paper"], ["invalid", "/login"]]) {
    const response = await bootstrap.GET(new NextRequest(`http://0.0.0.0:10000/companion/bootstrap?ticket=${ticket}&returnTo=/floating-reader/paper`));
    const target = new URL(response.headers.get("location"));
    assert.equal(target.origin, "https://paperly-7ck5.onrender.com");
    assert.equal(target.pathname, path);
  }
  // Independent route instances share only the database stub, not their registry.
  let saved = null;
  let unavailable = false;
  stubs["@/lib/db/client"] = { getAdminClient: () => ({ from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: saved, error: unavailable ? {} : null }) }) }),
    upsert: async (row) => { saved = row; return { error: null }; },
    delete: () => ({ eq: async () => { saved = null; return { error: null }; } }),
  }) }) };
  const writer = load("../src/app/api/companion/status/route.ts", stubs);
  const reader = load("../src/app/api/companion/status/route.ts", stubs);
  const post = (originHeader, cookie = "session=valid", suffix = "") => new NextRequest(`http://0.0.0.0:10000/api/companion/status${suffix}`, {
    method: "POST", headers: { origin: originHeader, cookie },
  });
  assert.equal((await writer.POST(post("https://evil.example"))).status, 403);
  assert.equal((await writer.POST(post("https://paperly-7ck5.onrender.com", ""))).status, 401);
  assert.equal((await writer.POST(post("https://paperly-7ck5.onrender.com"))).status, 204);
  assert.equal((await (await reader.GET()).json()).active, true);
  saved.last_seen_at = new Date(Date.now() - 13000).toISOString();
  assert.equal((await (await reader.GET()).json()).active, false);
  unavailable = true;
  const unknown = await reader.GET();
  assert.equal(unknown.status, 503);
  assert.equal((await unknown.json()).active, null);
  unavailable = false;
  await writer.POST(post("https://paperly-7ck5.onrender.com", "session=valid", "?active=0"));
  assert.equal((await (await reader.GET()).json()).active, false);
  process.env.NODE_ENV = "development";
  assert.equal(origin.companionOrigin("http://localhost:3002/api"), "http://localhost:3002");
  console.log("Companion launch: origin, redirects, authentication, shared presence, expiry and unavailable state passed.");
} finally {
  process.env = previousEnv;
}
