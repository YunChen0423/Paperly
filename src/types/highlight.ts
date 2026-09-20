export type HighlightRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type HighlightPosition = {
  page: number;
  rects: HighlightRect[];
};

export type Highlight = {
  id: string;
  paper_id: string;
  text: string;
  page: number;
  position: HighlightPosition | null;
  note: string | null;
  created_at: string;
};

export type HighlightInput = {
  paper_id: string;
  text: string;
  page: number;
  position?: HighlightPosition | null;
  note?: string | null;
};
