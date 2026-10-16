import type { Paper } from "@/types/paper";
import { parsePdfBuffer } from "@/lib/pdf/parser";
import { uploadPaperFile } from "@/lib/storage/paper-files";
import * as paperService from "./paper-service";
import { startTranslatePdfAction } from "./translate-pdf-action";
import { completePaperMetadata } from "./complete-paper-metadata";

export const MAX_ATTACHED_PDF_BYTES = 50 * 1024 * 1024;

function clearPdfState(values: Paper["ai_values"]): Paper["ai_values"] {
  const result = { ...values };
  for (const key of Object.keys(result)) {
    if (key.startsWith("__pdf_") || key.startsWith("__translated_pdf_") || key.startsWith("__paper_framework")) {
      delete result[key];
    }
  }
  delete result.__keywords_checked;
  return result;
}

export function validPaperId(id: string): boolean {
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
}

export async function attachPdfBufferToPaper(id: string, buffer: ArrayBuffer): Promise<{ source: string }> {
  if (!validPaperId(id)) throw new Error("论文 ID 无效");
  if (buffer.byteLength === 0) throw new Error("PDF 文件为空");
  if (buffer.byteLength > MAX_ATTACHED_PDF_BYTES) throw new Error("单个 PDF 不能超过 50 MB");

  const paper = await paperService.getPaper(id);
  if (!paper) throw new Error("论文不存在或无权访问");

  try {
    await parsePdfBuffer(buffer, 1);
  } catch {
    throw new Error("文件无法解析为有效 PDF，请重新选择");
  }

  let source: string;
  try {
    source = await uploadPaperFile(id, "original", buffer, "application/pdf");
  } catch (error) {
    throw new Error(`PDF 上传失败：${error instanceof Error ? error.message : "未知错误"}`);
  }

  await paperService.updatePaper(id, {
    pdf_source: source,
    ai_values: {
      ...clearPdfState(paper.ai_values),
      __pdf_source_label: "手动上传",
    },
  });
  try { await completePaperMetadata(id, buffer); } catch { /* PDF 已附加；详情页仍可重试补全。 */ }
  try { await startTranslatePdfAction(id); } catch { /* PDF 已成功附加；翻译可在阅读页重试。 */ }
  return { source };
}
