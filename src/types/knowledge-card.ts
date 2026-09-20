export type KnowledgeCard = {
  id: string;
  title: string;
  content: string;
  paper_id: string | null;
  highlight_id: string | null;
  source_text: string | null;
  source_page: number | null;
  project_ids: string[];
  tags: string[];
  created_at: string;
  updated_at: string;
};

export type KnowledgeCardInput = {
  title: string;
  content: string;
  paper_id?: string | null;
  highlight_id?: string | null;
  source_text?: string | null;
  source_page?: number | null;
  project_ids?: string[];
  tags?: string[];
};
