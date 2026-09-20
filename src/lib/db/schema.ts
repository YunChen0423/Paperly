import type { ReadingStatus } from "@/types/paper";
import type { FieldDefinitionType } from "@/types/ai-field";
import type { HighlightPosition } from "@/types/highlight";

export const TABLES = {
  papers: "papers",
  projects: "projects",
  highlights: "highlights",
  knowledgeCards: "knowledge_cards",
  fieldDefinitions: "field_definitions",
  paperProjects: "paper_projects",
  knowledgeCardProjects: "knowledge_card_projects",
} as const;

export type PaperRow = {
  id: string;
  title: string;
  chinese_title: string | null;
  website_url: string | null;
  pdf_source: string | null;
  publication_source: string | null;
  paper_types: string[];
  published_at: string | null;
  keywords: string[];
  reading_status: ReadingStatus;
  my_notes: string | null;
  ai_values: Record<string, string | string[]>;
  created_at: string;
  updated_at: string;
};

export type ProjectRow = {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
};

export type HighlightRow = {
  id: string;
  paper_id: string;
  text: string;
  page: number;
  position: HighlightPosition | null;
  note: string | null;
  created_at: string;
};

export type KnowledgeCardRow = {
  id: string;
  title: string;
  content: string;
  paper_id: string | null;
  highlight_id: string | null;
  source_text: string | null;
  source_page: number | null;
  tags: string[];
  created_at: string;
  updated_at: string;
};

export type FieldDefinitionRow = {
  id: string;
  name: string;
  prompt: string;
  type: FieldDefinitionType;
  enabled: boolean;
  order: number;
  created_at: string;
  updated_at: string;
};

export type PaperProjectRow = {
  paper_id: string;
  project_id: string;
};

export type KnowledgeCardProjectRow = {
  knowledge_card_id: string;
  project_id: string;
};

type TableOf<Row> = {
  Row: Row;
  Insert: Partial<Row>;
  Update: Partial<Row>;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      papers: TableOf<PaperRow>;
      projects: TableOf<ProjectRow>;
      highlights: TableOf<HighlightRow>;
      knowledge_cards: TableOf<KnowledgeCardRow>;
      field_definitions: TableOf<FieldDefinitionRow>;
      paper_projects: TableOf<PaperProjectRow>;
      knowledge_card_projects: TableOf<KnowledgeCardProjectRow>;
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
  };
};
