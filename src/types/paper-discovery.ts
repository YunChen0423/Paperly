export type DiscoveryCadenceDays = 3 | 7;
export type DiscoveryTaskStatus = "idle" | "running" | "success" | "failed";

export type PaperDiscoveryTask = {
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

export type PaperDiscoveryTaskInput = Pick<
  PaperDiscoveryTask,
  | "name"
  | "search_prompt"
  | "classification_criteria"
  | "project_id"
  | "cadence_days"
  | "paper_limit"
  | "enabled"
>;

export type DiscoveryRunResult = {
  considered: number;
  added: number;
  skippedDuplicates: number;
};
