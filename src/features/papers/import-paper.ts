import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { parseFromPdf, parseFromUrl, completeParsedMetadataWithAi } from "./parse-paper";
import { createPaper, findDuplicatePaper } from "./paper-service";
import { uploadPaperFile } from "@/lib/storage/paper-files";
import { buildPaperSearchIndexFromBuffer } from "@/lib/papers/paper-search-index";
import { startTranslatePdfAction } from "./translate-pdf-action";

export type ImportResult = {
  id: string;
  warning?: string;
  duplicate?: { title: string; addedAt: string };
};
export class PaperImportError extends Error {}

/** Shared by the streaming endpoint and legacy Server Actions. */
export async function importPaper(
  input: File | string,
  onStage: (stage: string) => void = () => {},
): Promise<ImportResult> {
  const requestId = crypto.randomUUID();
  const started = Date.now();
  let stage = "接收文件";
  const report = (next: string) => {
    stage = next;
    console.info("[Paperly import] stage", { requestId, stage, elapsedMs: Date.now() - started });
    onStage(stage);
  };
  try {
    let buffer: ArrayBuffer | null = null;
    if (typeof input !== "string") {
      if (!input.name.toLowerCase().endsWith(".pdf") || input.size === 0) throw new PaperImportError("请选择非空的 PDF 文件。");
      if (input.size > 50 * 1024 * 1024) throw new PaperImportError("单个 PDF 不能超过 50 MB。");
      buffer = await input.arrayBuffer();
      const magic = new TextDecoder().decode(buffer.slice(0, 1024));
      if (!magic.includes("%PDF-")) throw new PaperImportError("这个文件不是有效的 PDF，请重新导出后上传。");
    } else if (!/^https?:\/\//i.test(input)) {
      throw new PaperImportError("请输入有效的 HTTP 或 HTTPS 论文链接。");
    }
    report(typeof input === "string" ? "获取论文和 PDF" : "解析 PDF 正文");
    const local = typeof input === "string" ? await parseFromUrl(input) : await parseFromPdf("", buffer!);
    buffer ??= local.pdf_buffer;
    report("检查重复论文");
    const duplicate = await findDuplicatePaper(local);
    if (duplicate) return { id: duplicate.id, duplicate: { title: duplicate.title, addedAt: duplicate.created_at } };
    report("识别论文信息");
    const parsed = await completeParsedMetadataWithAi(local, { maxAttempts: 2, timeoutMs: 20000 });
    if (!parsed.title) throw new PaperImportError("未能识别论文标题。PDF 可能是扫描件、加密文件或缺少正文，请检查文件后重试。");
    if (parsed.title !== local.title) {
      const existing = await findDuplicatePaper(parsed);
      if (existing) return { id: existing.id, duplicate: { title: existing.title, addedAt: existing.created_at } };
    }
    const id = crypto.randomUUID();
    let source = parsed.pdf_source;
    if (buffer) {
      report("保存 PDF 文件");
      try {
        source = await uploadPaperFile(id, "original", buffer, "application/pdf");
      } catch (error) {
        console.error("[Paperly import] storage failed", { requestId, error });
        throw new PaperImportError("PDF 文件保存失败，请检查网络后重试。");
      }
    }
    // A preprint may legitimately lack a venue or publication month. Keep the
    // original PDF and known fields, and surface the missing metadata as a warning.
    const missing = [!parsed.chinese_title && "中文标题", !parsed.publication_source && "来源", !parsed.published_at && "日期", !parsed.paper_types.length && "类型"].filter(Boolean);
    const warning = [parsed.warning, missing.length ? `待补充：${missing.join("、")}` : null].filter(Boolean).join("；") || undefined;
    report("保存论文记录");
    await createPaper({
      id, title: parsed.title, chinese_title: parsed.chinese_title,
      website_url: parsed.website_url, pdf_source: source,
      publication_source: parsed.publication_source, published_at: parsed.published_at,
      keywords: parsed.keywords, paper_types: parsed.paper_types,
      ai_values: {
        ...(parsed.pdf_issue ? { __pdf_import_reason: parsed.pdf_issue } : {}),
        ...(parsed.pdf_discovery_label ? { __pdf_source_label: parsed.pdf_discovery_label } : {}),
        ...(parsed.original_url ? { __original_import_url: parsed.original_url } : {}),
      },
    });
    after(async () => {
      await Promise.allSettled([
        buffer ? buildPaperSearchIndexFromBuffer(id, parsed.title, buffer) : Promise.resolve(),
        source ? startTranslatePdfAction(id) : Promise.resolve(),
      ]).then((results) => results.forEach((result) => {
        if (result.status === "rejected") console.warn("[Paperly import] post-processing failed", { requestId, id, error: result.reason });
      }));
    });
    revalidatePath("/library");
    console.info("[Paperly import] completed", { requestId, id, elapsedMs: Date.now() - started });
    return { id, warning };
  } catch (error) {
    console.error("[Paperly import] failed", { requestId, stage, elapsedMs: Date.now() - started, error });
    if (error instanceof PaperImportError) throw error;
    throw new PaperImportError(`在“${stage}”阶段未能完成导入，请重试。问题编号：${requestId.slice(0, 8)}`);
  }
}
