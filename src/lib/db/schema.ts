import type { ReadingStatus } from "@/types/paper";
import type { FieldDefinitionType } from "@/types/ai-field";
import type { HighlightPosition } from "@/types/highlight";
import type { DiscoveryCadenceDays, DiscoveryTaskStatus } from "@/types/paper-discovery";

export const TABLES = {
  appMembers: "app_members",
  papers: "papers",
  projects: "projects",
  highlights: "highlights",
  knowledgeCards: "knowledge_cards",
  fieldDefinitions: "field_definitions",
  paperProjects: "paper_projects",
  knowledgeCardProjects: "knowledge_card_projects",
  paperDiscoveryTasks: "paper_discovery_tasks",
} as const;

export type PaperRow = {
  id: string;
  owner_id: string | null;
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
  owner_id: string | null;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
};

export type HighlightRow = {
  id: string;
  owner_id: string | null;
  paper_id: string;
  text: string;
  page: number;
  position: HighlightPosition | null;
  note: string | null;
  created_at: string;
};

export type KnowledgeCardRow = {
  id: string;
  owner_id: string | null;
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
  owner_id: string | null;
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
  owner_id: string | null;
};

export type KnowledgeCardProjectRow = {
  knowledge_card_id: string;
  project_id: string;
  owner_id: string | null;
};

export type AppMemberRow = {
  user_id: string;
  role: "owner" | "member";
  active: boolean;
  password_set_at: string | null;
  created_at: string;
};

export type AiDailyUsageRow = {
  user_id: string;
  usage_day: string;
  call_count: number;
};

export type PaperDiscoveryTaskRow = {
  id: string;
  owner_id: string | null;
  name: string;
  search_prompt: string;
  classification_criteria: string;
  project_id: string;
  cadence_days: DiscoveryCadenceDays;
  paper_limit: number;
  enabled: boolean;
  last_status: DiscoveryTaskStatus;
  last_error: string | null;
  last_run_at: string | null;
  next_run_at: string;
  last_considered_count: number;
  last_added_count: number;
  created_at: string;
  updated_at: string;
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
      invitation_requests: TableOf<{ id: string; email: string; name: string; affiliation: string; reason: string; created_at: string; notified_at: string | null }>;
      companion_presence: TableOf<{ user_id: string; last_seen_at: string }>;
      app_members: TableOf<AppMemberRow>;
      ai_daily_usage: TableOf<AiDailyUsageRow>;
      papers: TableOf<PaperRow>;
      projects: TableOf<ProjectRow>;
      highlights: TableOf<HighlightRow>;
      knowledge_cards: TableOf<KnowledgeCardRow>;
      field_definitions: TableOf<FieldDefinitionRow>;
      paper_projects: TableOf<PaperProjectRow>;
      knowledge_card_projects: TableOf<KnowledgeCardProjectRow>;
      paper_discovery_tasks: TableOf<PaperDiscoveryTaskRow>;
    };
    Views: Record<string, never>;
    Functions: {
      reserve_invitation_request: { Args: { p_email: string; p_name: string; p_affiliation: string; p_reason: string }; Returns: string | null };
      consume_ai_quota: { Args: Record<string, never>; Returns: boolean };
      consume_ai_quota_for_user: { Args: { target_user: string }; Returns: boolean };
    };
  };
};
