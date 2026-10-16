import {
  PAPER_MAP_ICONS,
  PAPER_MAP_NODE_TYPES,
  PAPER_MAP_RELATION_TYPES,
  PAPER_MAP_STAGES,
  type PaperMap,
  type PaperMapIcon,
  type PaperMapNodeType,
  type PaperMapRelationType,
  type PaperMapStage,
} from "@/types/paper-map";

const stages = new Set<string>(PAPER_MAP_STAGES);
const nodeTypes = new Set<string>(PAPER_MAP_NODE_TYPES);
const icons = new Set<string>(PAPER_MAP_ICONS);
const relationTypes = new Set<string>(PAPER_MAP_RELATION_TYPES);

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function text(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

export function parsePaperMap(value: unknown, pageCount: number): PaperMap | null {
  const source = record(value);
  if (!source) return null;
  const quickReadSource = record(source.quick_read ?? source.quickRead) ?? {};
  const rawNodes = Array.isArray(source.nodes) ? source.nodes : [];
  const nodes = rawNodes.slice(0, 30).flatMap((rawNode) => {
    const node = record(rawNode);
    const visual = record(node?.visual);
    if (!node || !visual) return [];
    const stage = text(node.stage, 20);
    const type = text(node.type, 30);
    const icon = text(visual.icon, 30);
    const label = text(node.label, 60);
    const summary = text(node.summary, 220);
    if (!stages.has(stage) || !nodeTypes.has(type) || !icons.has(icon) || !label || !summary) return [];
    const rawEvidence = Array.isArray(node.evidence) ? node.evidence : [];
    const evidence = rawEvidence.slice(0, 4).flatMap((rawItem) => {
      const item = record(rawItem);
      const page = item?.page;
      if (!Number.isInteger(page) || (page as number) < 1 || (page as number) > pageCount) return [];
      const quote = text(item?.quote ?? item?.text, 260);
      return [{ page: page as number, quote: quote || undefined }];
    });
    if (!evidence.length) return [];
    const importance = Number(visual.importance);
    const confidence = Number(node.confidence);
    return [{
      id: text(node.id, 60) || `${stage}_${label}`,
      stage: stage as PaperMapStage,
      type: type as PaperMapNodeType,
      label,
      summary,
      detail: text(node.detail, 500) || undefined,
      visual: {
        icon: icon as PaperMapIcon,
        importance: Number.isFinite(importance) ? Math.max(1, Math.min(5, Math.round(importance))) : 3,
        showOnOverview: visual.show_on_overview === true || visual.showOnOverview === true,
      },
      evidence,
      confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0.5,
    }];
  });
  if (!nodes.length) return null;
  const nodeIds = new Set(nodes.map((node) => node.id));
  const rawRelations = Array.isArray(source.relations) ? source.relations : [];
  const relations = rawRelations.slice(0, 50).flatMap((rawRelation) => {
    const relation = record(rawRelation);
    const sourceId = text(relation?.source, 60);
    const target = text(relation?.target, 60);
    const type = text(relation?.type, 30);
    if (!nodeIds.has(sourceId) || !nodeIds.has(target) || !relationTypes.has(type)) return [];
    return [{ source: sourceId, target, type: type as PaperMapRelationType }];
  });
  const oneSentence = text(quickReadSource.one_sentence ?? quickReadSource.oneSentence, 240);
  return {
    schemaVersion: "1.0",
    quickRead: {
      oneSentence: oneSentence || nodes.map((node) => node.label).slice(0, 3).join("；"),
      researchObject: text(quickReadSource.research_object ?? quickReadSource.researchObject, 100) || undefined,
      researchMaterial: text(quickReadSource.research_material ?? quickReadSource.researchMaterial, 100) || undefined,
      aiRole: text(quickReadSource.ai_role ?? quickReadSource.aiRole, 100) || undefined,
      output: text(quickReadSource.output, 100) || undefined,
    },
    nodes,
    relations,
  };
}
