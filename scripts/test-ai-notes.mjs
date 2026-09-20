import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, Module } from "node:module";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function loadTypeScript(path, jsx = false) {
  const filename = join(process.cwd(), path);
  const output = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: jsx ? ts.JsxEmit.ReactJSX : undefined },
  }).outputText;
  const compiled = new Module(filename);
  compiled.filename = filename;
  compiled.paths = Module._nodeModulePaths(process.cwd());
  compiled._compile(output, filename);
  return compiled.exports;
}

const { limitAiNote } = loadTypeScript("src/lib/ai/ai-note-format.ts");
assert.equal(Array.from(limitAiNote("字".repeat(400))).length, 200);
assert.ok(limitAiNote(["甲".repeat(150), "乙".repeat(150)]).join("").length <= 200);

const { AIRecordMarkdown } = loadTypeScript("src/components/papers/AIRecordMarkdown.tsx", true);
const html = renderToStaticMarkup(React.createElement(AIRecordMarkdown, { text: "## 标题\n- **重点**\n- `代码`\n<script>alert(1)</script>" }));
assert.match(html, /<strong>重点<\/strong>/);
assert.match(html, /<ul/);
assert.match(html, /<code/);
assert.doesNotMatch(html, /<script>/);
const blocks = AIRecordMarkdown({ text: "开头\n- 第一条\n- 第二条\n结尾" }).props.children;
assert.equal(new Set(blocks.map((block) => block.key)).size, blocks.length);
console.log("AI Notes formatting: passed");
