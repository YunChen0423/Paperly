import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

async function load(path) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
}
const { normalizePublicationSource, conferenceFromText } = await load("../src/lib/papers/publication-source.ts");
for (const source of ["CHI’26", "CHI '26", "CHI2026", "Proceedings of the 2026 CHI Conference on Human Factors in Com-", "Proceedings of the 2026 CHI Conference on Human Factors in Computing Systems"]) {
  assert.equal(normalizePublicationSource(source), "CHI 2026");
}
assert.equal(normalizePublicationSource("Proceedings of the 2026 Conference on Human Factors in Computing Systems"), "CHI 2026");
assert.equal(normalizePublicationSource("ServDes 2025"), "ServDes 2025");
assert.equal(normalizePublicationSource("Nature Human Behaviour"), "Nature Human Behaviour");
assert.equal(normalizePublicationSource(null), null);
assert.equal(conferenceFromText("A paper title\nCHI ’26, April 13–17, 2026\nAbstract"), "CHI 2026");

const { headingLevel, readPdfOutline } = await load("../src/lib/pdf/outline.ts");
assert.equal(headingLevel({ text: "3.2 Research Design", size: 12, bold: true }, 10), 1);
assert.equal(headingLevel({ text: "12 participants completed the study.", size: 10, bold: false }, 10), null);
assert.equal(headingLevel({ text: "References", size: 10, bold: false }, 10), 0);
assert.equal(headingLevel({ text: "https://example.com", size: 14, bold: true }, 10), null);
const doc = {
  numPages: 4,
  getOutline: async () => [{ title: "Methods", dest: "methods", items: [{ title: "Study", dest: [2, { name: "Fit" }], items: [] }] }],
  getDestination: async () => [{ num: 12, gen: 0 }, { name: "XYZ" }, 0, 600],
  getPageIndex: async () => 1,
  getPage: async () => ({ getViewport: () => ({ height: 800, convertToViewportPoint: (x, y) => [x, 800 - y] }) }),
};
const native = await readPdfOutline(doc);
assert.equal(native.source, "bookmarks");
assert.deepEqual(native.entries.map(({ page, level, top }) => [page, level, top]), [[2, 0, 0.25], [3, 1, 0]]);
const noText = { ...doc, getOutline: async () => null, getPage: async () => ({ getViewport: () => ({ height: 800 }), getTextContent: async () => ({ items: [], styles: {} }) }) };
const fallback = await readPdfOutline(noText);
assert.equal(fallback.source, "pages");
assert.equal(fallback.entries.length, 4);
const abort = new AbortController(); abort.abort();
await assert.rejects(() => readPdfOutline(doc, abort.signal), { name: "AbortError" });
console.log("Reading navigation: 18 assertions passed (venue names, heading detection, bookmark destinations, empty PDFs, cancellation).");
