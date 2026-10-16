import type { Paper, PaperInput } from "@/types/paper";
import { completeParsedMetadataWithAi, parseFromPdf, type ParsedPaperFields } from "./parse-paper";
import * as paperService from "./paper-service";

export async function completePaperMetadata(
  id: string,
  pdfBuffer?: ArrayBuffer,
): Promise<{ paper: Paper; parsed: ParsedPaperFields; updated: boolean }> {
  const paper = await paperService.getPaper(id);
  if (!paper) throw new Error("论文不存在");
  if (!paper.pdf_source) throw new Error("该论文没有 PDF 来源");

  const parsedLocal = await parseFromPdf(paper.pdf_source, pdfBuffer, false, id);
  const parsed = await completeParsedMetadataWithAi({
    ...parsedLocal,
    title: paper.title || parsedLocal.title,
    chinese_title: paper.chinese_title || parsedLocal.chinese_title,
    website_url: paper.website_url || parsedLocal.website_url,
    publication_source: paper.publication_source || parsedLocal.publication_source,
    published_at: paper.published_at || parsedLocal.published_at,
    keywords: paper.keywords.length ? paper.keywords : parsedLocal.keywords,
    paper_types: paper.paper_types.length ? paper.paper_types : parsedLocal.paper_types,
  });

  const patch: Partial<PaperInput> = {};
  if ((!paper.title || paper.title === "(未命名论文)") && parsed.title) patch.title = parsed.title;
  if (!paper.chinese_title && parsed.chinese_title) patch.chinese_title = parsed.chinese_title;
  if (!paper.website_url && parsed.website_url) patch.website_url = parsed.website_url;
  if (!paper.publication_source && parsed.publication_source) patch.publication_source = parsed.publication_source;
  if (!paper.published_at && parsed.published_at) patch.published_at = parsed.published_at;
  if (paper.keywords.length === 0 && parsed.keywords.length > 0) patch.keywords = parsed.keywords;
  if (paper.paper_types.length === 0 && parsed.paper_types.length > 0) patch.paper_types = parsed.paper_types;
  if (paper.keywords.length === 0) {
    patch.ai_values = { ...paper.ai_values, __keywords_checked: "v3" };
  }

  const updated = Object.keys(patch).length > 0;
  return {
    paper: updated ? await paperService.updatePaper(id, patch) : paper,
    parsed,
    updated,
  };
}
