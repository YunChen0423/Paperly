import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/papers/pdf-discovery.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
});
const discovery = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

const candidates = discovery.parseOpenAlexPdfCandidates({
  best_oa_location: {
    pdf_url: "https://repository.example/paper.pdf",
    landing_page_url: "https://repository.example/paper",
  },
  locations: [
    { pdf_url: "https://repository.example/paper.pdf" },
    { pdf_url: "https://author.example/manuscript.pdf" },
  ],
});

assert.equal(candidates.length, 2);
assert.equal(candidates[0].label, "OpenAlex 开放版本");
assert.equal(candidates[0].landingUrl, "https://repository.example/paper");
assert.equal(candidates[1].url, "https://author.example/manuscript.pdf");
assert.equal(discovery.paperTitleMatches(
  "When Influencers Delegate Replies: How Social AI Agents Shape User Engagement",
  "When Influencers Delegate Replies",
  "How Social AI Agents Shape User Engagement",
), true);
assert.equal(discovery.paperTitleMatches(
  "When Influencers Delegate Replies",
  "A Completely Different Study",
  "unrelated content about databases and networking",
), false);

console.log("PDF discovery: 6 assertions passed (candidate parsing, deduplication and title verification).");
