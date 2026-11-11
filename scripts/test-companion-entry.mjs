import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
function load(path, stubs) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function("require", "exports", outputText)((name) => stubs[name] ?? require(name), exports);
  return exports;
}
const stubs = {
  "@/components/ui/button": { Button: ({ children, variant, ...props }) => React.createElement("button", { ...props, "data-variant": variant }, children) },
  "@/components/ui/dialog": Object.fromEntries(["Dialog", "DialogContent", "DialogDescription", "DialogHeader", "DialogTitle"].map((name) => [name, () => null])),
  "@/lib/reading-session": { loadReadingSession: () => null },
  "@/lib/companion": {},
};
const { FloatingReadingDock } = load("../src/components/reading/FloatingReadingDock.tsx", stubs);
const originalUseState = React.useState;
try {
  for (const active of [null, false, true]) {
    for (const collapsed of [false, true]) {
      let index = 0;
      React.useState = (initial) => originalUseState(index++ === 0 ? active : initial);
      const html = renderToStaticMarkup(React.createElement(FloatingReadingDock, { collapsed }));
      assert.match(html, /aria-label="打开 Desktop Reader"/);
      assert.equal((html.match(/<button/g) ?? []).length, 1, "exactly one website entry regardless of presence");
      assert.equal(html.includes("<span>Desktop Reader</span>"), !collapsed);
      assert.equal(html.includes("fixed bottom"), false, "no competing website floating bubble");
      assert.equal(html.includes("正在打开 Paperly Desktop Reader"), false, "no loading modal");
    }
  }
  console.log("Companion entry: always visible for unknown/offline/online states, expanded/collapsed sidebar, one control, no loading modal.");
} finally {
  React.useState = originalUseState;
}
