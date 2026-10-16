import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

async function moduleUrl(path, replacements = []) {
  let source = await readFile(new URL(path, import.meta.url), "utf8");
  for (const [from, to] of replacements) source = source.replaceAll(from, to);
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
  });
  return `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`;
}

const typesUrl = await moduleUrl("../src/types/paper-map.ts");
const parserUrl = await moduleUrl("../src/lib/papers/paper-map.ts", [["@/types/paper-map", typesUrl]]);
const { parsePaperMap } = await import(parserUrl);

const stages = ["why", "rq", "how", "what", "so_what"];
const nodes = stages.map((stage, index) => ({
  id: `${stage}_01`,
  stage,
  type: ["gap", "research_question", "method", "finding", "contribution"][index],
  label: `节点 ${index + 1}`,
  summary: "用于测试的节点摘要",
  detail: "用于展开阅读的细节",
  visual: { icon: ["warning", "question", "experiment", "insight", "idea"][index], importance: index === 0 ? 9 : 3, show_on_overview: true },
  evidence: [{ page: index + 1, text: `Evidence ${index + 1}` }, { page: 99, text: "invalid" }],
  confidence: 1.2,
}));

const parsed = parsePaperMap({
  schema_version: "1.0",
  quick_read: { one_sentence: "一句话理解", research_object: "研究对象" },
  nodes,
  relations: [
    { source: "why_01", target: "rq_01", type: "motivates" },
    { source: "missing", target: "rq_01", type: "motivates" },
  ],
}, 5);

assert.ok(parsed);
assert.equal(parsed.nodes.length, 5);
assert.deepEqual(parsed.nodes.map((node) => node.stage), stages);
assert.equal(parsed.nodes[0].visual.importance, 5);
assert.equal(parsed.nodes[0].evidence.length, 1);
assert.equal(parsed.nodes[0].evidence[0].quote, "Evidence 1");
assert.equal(parsed.nodes[0].confidence, 1);
assert.equal(parsed.relations.length, 1);
assert.equal(parsed.quickRead.researchObject, "研究对象");
assert.equal(parsePaperMap([], 5), null);
assert.equal(parsePaperMap({ nodes: [{ ...nodes[0], stage: "invalid" }] }, 5), null);

console.log("Paper map: 11 assertions passed (schema parsing, bounds, evidence and relations).");
