import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/papers/doi-metadata.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
});
const { doiFromUrl, parseCrossrefMetadata } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

assert.equal(doiFromUrl("https://pubsonline.informs.org/doi/10.1287/isre.2025.2270"), "10.1287/isre.2025.2270");
assert.equal(doiFromUrl("https://doi.org/10.1145/1234.5678"), "10.1145/1234.5678");
assert.equal(doiFromUrl("https://example.com/article"), null);

const metadata = parseCrossrefMetadata({ message: {
  DOI: "10.1287/isre.2025.2270",
  title: ["When Influencers Delegate Replies"],
  "container-title": ["Information Systems Research"],
  "published-online": { "date-parts": [[2026, 5, 8]] },
  subject: ["social AI agent"],
  abstract: "<jats:p>AI &amp; engagement.</jats:p>",
  link: [{ URL: "https://publisher.example/doi/pdf/10.1287/test", "content-type": "application/pdf" }],
} }, "10.1287/isre.2025.2270");

assert.ok(metadata);
assert.equal(metadata.title, "When Influencers Delegate Replies");
assert.equal(metadata.publicationSource, "Information Systems Research");
assert.equal(metadata.publishedAt, "2026-05-08");
assert.deepEqual(metadata.keywords, ["social AI agent"]);
assert.equal(metadata.abstract, "AI & engagement.");
assert.deepEqual(metadata.pdfCandidates, [{ url: "https://publisher.example/doi/pdf/10.1287/test", label: "Crossref 全文链接" }]);
assert.equal(parseCrossrefMetadata({ message: {} }, "10.1/missing"), null);

console.log("DOI metadata: 11 assertions passed (URL extraction, Crossref fields, PDF links, dates and markup).");
