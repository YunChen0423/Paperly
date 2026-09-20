export type BaseFieldKey =
  | "title"
  | "chinese_title"
  | "website_url"
  | "publication_source"
  | "paper_types"
  | "published_at"
  | "keywords";

export const BASE_PAPER_FIELDS: { key: BaseFieldKey; label: string }[] = [
  { key: "title", label: "原文标题" },
  { key: "chinese_title", label: "中文简要标题" },
  { key: "website_url", label: "官网链接" },
  { key: "publication_source", label: "来源" },
  { key: "paper_types", label: "类型" },
  { key: "published_at", label: "发布时间" },
  { key: "keywords", label: "关键词" },
];
