export const PAPER_MAP_STAGES = ["why", "rq", "how", "what", "so_what"] as const;
export type PaperMapStage = (typeof PAPER_MAP_STAGES)[number];

export const PAPER_MAP_NODE_TYPES = [
  "context", "problem", "gap", "research_question", "hypothesis", "claim",
  "method", "participant", "procedure", "system", "intervention", "evaluation",
  "finding", "result", "mechanism", "contribution", "implication",
  "design_principle", "limitation",
] as const;
export type PaperMapNodeType = (typeof PAPER_MAP_NODE_TYPES)[number];

export const PAPER_MAP_ICONS = [
  "person", "audience", "group", "dialogue", "question", "search", "experiment",
  "survey", "interview", "diary", "system", "ai", "workflow", "network", "history",
  "tag", "data", "chart", "comparison", "insight", "idea", "relationship", "loop", "warning",
] as const;
export type PaperMapIcon = (typeof PAPER_MAP_ICONS)[number];

export const PAPER_MAP_RELATION_TYPES = [
  "motivates", "addresses", "tests", "supports", "produces", "explains", "leads_to", "contrasts_with",
] as const;
export type PaperMapRelationType = (typeof PAPER_MAP_RELATION_TYPES)[number];

export type PaperMapEvidence = {
  page: number;
  quote?: string;
};

export type PaperMapNode = {
  id: string;
  stage: PaperMapStage;
  type: PaperMapNodeType;
  label: string;
  summary: string;
  detail?: string;
  visual: {
    icon: PaperMapIcon;
    importance: number;
    showOnOverview: boolean;
  };
  evidence: PaperMapEvidence[];
  confidence: number;
};

export type PaperMapRelation = {
  source: string;
  target: string;
  type: PaperMapRelationType;
};

export type PaperMap = {
  schemaVersion: "1.0";
  quickRead: {
    oneSentence: string;
    researchObject?: string;
    researchMaterial?: string;
    aiRole?: string;
    output?: string;
  };
  nodes: PaperMapNode[];
  relations: PaperMapRelation[];
};
