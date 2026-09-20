export type ReadingStatus = "To Read" | "Reading" | "Read" | "Archived";

export type Paper = {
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
  project_ids: string[];
  my_notes: string | null;
  ai_values: Record<string, string | string[]>;
  created_at: string;
  updated_at: string;
};

export type PaperInput = {
  id?: string;
  title: string;
  chinese_title?: string | null;
  website_url?: string | null;
  pdf_source?: string | null;
  publication_source?: string | null;
  paper_types?: string[];
  published_at?: string | null;
  keywords?: string[];
  reading_status?: ReadingStatus;
  project_ids?: string[];
  my_notes?: string | null;
  ai_values?: Record<string, string | string[]>;
};
