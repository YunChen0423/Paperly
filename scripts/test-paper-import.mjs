import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(path, stubs) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function("require", "exports", outputText)((name) => stubs[name] ?? require(name), exports);
  return exports;
}

const fallback = { title: "A valid preprint", chinese_title: null, website_url: null, pdf_source: "", publication_source: null, published_at: null, keywords: [], paper_types: [], raw_text: "Paper contents" };
const file = new File(["%PDF-1.7\ncontents"], "preprint.pdf", { type: "application/pdf" });
let existing = null;
let failStorage = false;
let saved = [];
let deferred = [];
let aiOptions;
let translations = 0;
const { importPaper } = load("../src/features/papers/import-paper.ts", {
  "next/server": { after: (task) => deferred.push(task) },
  "next/cache": { revalidatePath() {} },
  "./parse-paper": {
    parseFromPdf: async () => ({ ...fallback }),
    parseFromUrl: async () => ({ ...fallback }),
    completeParsedMetadataWithAi: async (fields, options) => { aiOptions = options; return fields; },
  },
  "./paper-service": {
    findDuplicatePaper: async () => existing,
    createPaper: async (paper) => { saved.push(paper); return paper; },
  },
  "@/lib/storage/paper-files": { uploadPaperFile: async () => {
    if (failStorage) throw new Error("provider credentials must not reach browser");
    return "/api/papers/example/files/original";
  } },
  "@/lib/papers/paper-search-index": { buildPaperSearchIndexFromBuffer: async () => {} },
  "./translate-pdf-action": { startTranslatePdfAction: async () => { translations++; } },
});

const originalError = console.error;
console.error = () => {};
try {
  const stages = [];
  const result = await importPaper(file, (stage) => stages.push(stage));
  assert.equal(saved.length, 1);
  assert.match(result.warning, /待补充/);
  assert.equal(saved[0].title, fallback.title, "missing venue/date must not reject valid preprints");
  assert.deepEqual(aiOptions, { maxAttempts: 2, timeoutMs: 20000 });
  assert.deepEqual(stages, ["解析 PDF 正文", "检查重复论文", "识别论文信息", "保存 PDF 文件", "保存论文记录"]);
  assert.equal(translations, 0, "import result must not wait for translation startup");
  await deferred[0]();
  assert.equal(translations, 1);

  existing = { id: "existing", title: fallback.title, created_at: "2026-01-01" };
  const duplicate = await importPaper(file);
  assert.equal(duplicate.id, "existing");
  assert.equal(saved.length, 1, "duplicates do not create records");
  existing = null;
  failStorage = true;
  await assert.rejects(() => importPaper(file), /PDF 文件保存失败/);
  assert.equal(saved.length, 1, "failed uploads must not create broken records");
  await assert.rejects(() => importPaper(new File(["not PDF"], "invalid.pdf")), /不是有效的 PDF/);
} finally { console.error = originalError; }

// Exercise the actual provider's transport callbacks with partial streaming
// responses, bounded uploads, queue draining, and an interrupted stream.
let state = [];
const refs = [];
let refIndex = 0;
let refreshes = 0;
class FakeXHR {
  static all = [];
  upload = {};
  status = 200;
  responseText = "";
  constructor() { FakeXHR.all.push(this); }
  open(method, path) { assert.equal(method, "POST"); assert.equal(path, "/api/papers/import"); }
  send(form) { assert.ok(form.get("file") || form.get("url")); }
  abort() { this.onabort?.(); }
  chunk(text) { this.responseText += text; this.onprogress?.(); }
}
globalThis.XMLHttpRequest = FakeXHR;
const React = require("react");
const { PaperImportProvider } = load("../src/components/papers/PaperImportProvider.tsx", {
  react: {
    ...React, useState: () => [state, (update) => { state = typeof update === "function" ? update(state) : update; }],
    useRef: (value) => refs[refIndex++] ?? (refs[refIndex - 1] = { current: value }),
    useCallback: (fn) => fn, useEffect() {},
  },
  "next/navigation": { useRouter: () => ({ refresh: () => refreshes++ }), usePathname: () => "/library" },
  "next/link": { __esModule: true, default: () => null },
  "@/components/ui/button": { Button: () => null },
});
const rendered = PaperImportProvider({ children: null });
rendered.props.value.enqueue([file, file, file]);
assert.equal(FakeXHR.all.length, 1, "large uploads are processed one at a time");
const first = FakeXHR.all[0];
first.upload.onprogress({ lengthComputable: true, loaded: 50, total: 100 });
assert.equal(state.find((job) => job.state === "running").uploadPercent, 50);
first.chunk('{"type":"stage","stage":"识别');
assert.equal(state[0].stage, "上传文件", "incomplete messages must not fail parsing");
first.chunk('论文信息"}\n');
assert.equal(state[0].stage, "识别论文信息");
first.chunk('{"type":"done","result":{"id":"saved"}}\n');
first.onload();
assert.equal(refreshes, 1);
assert.equal(FakeXHR.all.length, 2, "finishing one import starts the queued file");
FakeXHR.all[1].chunk('{"type":"error","message":"可读的错误原因"}\n');
FakeXHR.all[1].onload();
assert.equal(state[1].error, "可读的错误原因");
FakeXHR.all[2].onload();
assert.match(state[2].error, /连接中断/);
assert.equal(state[0].state, "done", "one failed file must not affect completed papers");
console.log("Paper import: partial metadata, deferred work, duplicates, storage errors, true upload progress, split streaming messages, queue and interrupted responses passed.");

let member = null;
let routeFailure = false;
const route = load("../src/app/api/papers/import/route.ts", {
  "@/lib/auth/server": {
    authEnabled: () => true, requireAuthConfiguration() {}, currentMember: async () => member,
  },
  "@/features/papers/import-paper": { importPaper: async (_input, report) => {
    report("解析 PDF 正文");
    if (routeFailure) throw new Error("PDF 文件保存失败，请重试。");
    return { id: "saved" };
  } },
  "@/lib/pdf/work-limit": { tryImportSlot: () => () => {} },
});
function importRequest(origin = "https://paperly.example") {
  const body = new FormData();
  body.set("file", file);
  return new Request("http://internal:10000/api/papers/import", {
    method: "POST", headers: { origin, host: "internal:10000", "x-forwarded-host": "paperly.example" }, body,
  });
}
assert.equal((await route.POST(importRequest("https://other.example"))).status, 403);
assert.equal((await route.POST(importRequest())).status, 401);
member = { id: "user" };
const response = await route.POST(importRequest());
const events = (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
assert.deepEqual(events.map((event) => event.type), ["stage", "done"]);
routeFailure = true;
const failedResponse = await route.POST(importRequest());
assert.match(await failedResponse.text(), /PDF 文件保存失败/);
console.log("Import route: forwarded public host, cross-origin rejection, membership check, streaming result and readable error passed.");
