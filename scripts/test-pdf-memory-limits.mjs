import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(path, stubs = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function("require", "exports", outputText)((name) => stubs[name] ?? require(name), exports);
  return exports;
}
const limits = load("../src/lib/pdf/work-limit.ts");
// Independently loaded route bundles must still share the global process gate.
const otherRoute = load("../src/lib/pdf/work-limit.ts");
let active = 0;
let peak = 0;
let unblock;
const first = limits.withPdfWork("first", async () => {
  peak = Math.max(peak, ++active);
  await new Promise((resolve) => { unblock = resolve; });
  active--;
});
assert.equal(otherRoute.tryPdfWork("thumbnail"), null, "busy thumbnails must decline before download");
const waiting = otherRoute.withPdfWork("second", async () => {
  peak = Math.max(peak, ++active);
  active--;
});
unblock();
await Promise.all([first, waiting]);
assert.equal(peak, 1);
await assert.rejects(() => limits.withPdfWork("failed", async () => { throw new Error("invalid PDF"); }), /invalid PDF/);
const release = limits.tryPdfWork("after-failure");
assert.equal(typeof release, "function");
release(); release();
const importRelease = limits.tryImportSlot();
assert.equal(otherRoute.tryImportSlot(), null);
importRelease();
otherRoute.tryImportSlot()();

let destroyed = 0;
let cleaned = 0;
let failLoad = false;
const parser = load("../src/lib/pdf/parser.ts", {
  "@/lib/storage/paper-files": {},
  "./work-limit": limits,
  "pdfjs-dist/legacy/build/pdf.mjs": { getDocument: () => ({
    promise: failLoad ? Promise.reject(new Error("damaged PDF")) : Promise.resolve({
      numPages: 3,
      getMetadata: async () => ({ info: { Title: "Paper" } }),
      getPage: async () => ({
        getTextContent: async () => ({ items: [] }), cleanup: () => { cleaned++; },
      }),
    }),
    destroy: async () => { destroyed++; },
  }) },
});
await parser.parsePdfBuffer(new ArrayBuffer(0));
assert.equal(cleaned, 3, "page resources must be released as each page finishes");
assert.equal(destroyed, 1);
failLoad = true;
await assert.rejects(() => parser.parsePdfBuffer(new ArrayBuffer(0)), /damaged PDF/);
assert.equal(destroyed, 2, "failed document loads must also release worker resources");
console.log("PDF memory guards: shared single-task gate, busy rejection, exception release, import admission, page cleanup and failed-worker cleanup passed.");
