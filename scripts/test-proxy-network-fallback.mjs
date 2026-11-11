import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);

class MockResponse {
  constructor(body = null, init = {}) {
    this.body = body;
    this.status = init.status ?? 200;
    this.headers = new Headers(init.headers);
    this.cookies = { set() {} };
  }

  static next() {
    const response = new MockResponse();
    response.kind = "next";
    return response;
  }

  static redirect(url) {
    const response = new MockResponse(null, { status: 307, headers: { location: String(url) } });
    response.kind = "redirect";
    return response;
  }

  static json(value, init = {}) {
    return new MockResponse(JSON.stringify(value), init);
  }
}

function request(path) {
  return {
    url: `http://localhost:3000${path}`,
    nextUrl: { pathname: path },
    cookies: {
      get: () => undefined,
      getAll: () => [{ name: "sb-test-auth-token", value: "existing-session" }],
      set() {},
    },
  };
}

const source = readFileSync(new URL("../src/proxy.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const exports = {};
const stubs = {
  "next/server": { NextResponse: MockResponse },
  "@supabase/ssr": {
    createServerClient: () => ({
      auth: { getClaims: async () => { throw new TypeError("network error"); } },
      from: () => { throw new Error("membership query must not run after auth network failure"); },
    }),
  },
  "@/lib/auth/companion-session": {
    COMPANION_SESSION_COOKIE: "paperly_companion_session",
    verifyCompanionToken: async () => null,
  },
};
new Function("require", "exports", outputText)((name) => stubs[name] ?? require(name), exports);

const previousNodeEnv = process.env.NODE_ENV;
const previousAuth = process.env.PAPERLY_AUTH_ENABLED;
process.env.PAPERLY_AUTH_ENABLED = "true";
try {
  process.env.NODE_ENV = "development";
  const login = await exports.proxy(request("/login"));
  assert.equal(login.status, 307);
  assert.equal(login.headers.get("location"), "http://localhost:3000/library");

  const library = await exports.proxy(request("/library"));
  assert.equal(library.kind, "next");

  process.env.NODE_ENV = "production";
  const production = await exports.proxy(request("/library"));
  assert.equal(production.status, 503);
  assert.equal(production.headers.get("retry-after"), "3");

  console.log("Proxy auth fallback: local session survives transient network errors; production remains closed.");
} finally {
  process.env.NODE_ENV = previousNodeEnv;
  process.env.PAPERLY_AUTH_ENABLED = previousAuth;
}
