import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, Module } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const filename = join(process.cwd(), "src/lib/db/client.ts");
const output = ts.transpileModule(readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const compiled = new Module(filename);
compiled.filename = filename;
compiled.paths = Module._nodeModulePaths(dirname(filename));
compiled._compile(output, filename);
const { getServerClient, withDatabaseReadState, tryDatabaseReadState } = compiled.exports;

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://paperly-test.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_local_test";
let requests = 0;
let failWrites = false;
globalThis.fetch = async (_input, init) => {
  requests++;
  const headers = new Headers(init?.headers);
  assert.equal(headers.get("apikey"), process.env.SUPABASE_SERVICE_ROLE_KEY);
  assert.equal(headers.get("authorization"), null);
  if (failWrites) {
    assert.notEqual(init?.method, "GET");
    return new Response('{"code":"PGRST303","message":"JWT issued at future"}', { status: 401, headers: { "content-type": "application/json" } });
  }
  if (requests === 1) {
    return new Response('[{"id":"project-1"}]', { status: 200, headers: { "content-type": "application/json" } });
  }
  return new Response('{"code":"PGRST303","message":"JWT issued at future"}', { status: 401, headers: { "content-type": "application/json" } });
};

const client = getServerClient();
const first = await withDatabaseReadState(() => client.from("projects").select("*"));
assert.equal(first.stale, false);
assert.equal(first.result.data?.[0].id, "project-1");
const second = await withDatabaseReadState(() => client.from("projects").select("*"));
assert.equal(second.stale, true);
assert.equal(second.result.error, null);
assert.equal(second.result.data?.[0].id, "project-1");
assert.equal(requests, 4);
failWrites = true;
const write = await withDatabaseReadState(() => client.from("projects").update({ name: "Changed" }).eq("id", "project-1"));
assert.equal(write.stale, false);
assert.equal(write.result.error?.message, "JWT issued at future");
assert.equal(requests, 5);
const unavailable = await tryDatabaseReadState(async () => { throw new Error("JWT issued at future"); });
assert.equal(unavailable.unavailable, true);
console.log("Database read fallback: passed");
