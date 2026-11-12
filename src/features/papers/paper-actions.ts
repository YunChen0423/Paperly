"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { getServerClient } from "@/lib/db/client";
import { TABLES } from "@/lib/db/schema";
import * as paperService from "./paper-service";
import * as projectService from "@/features/projects/project-service";
import { ensureDefaultFieldDefinitions, listFieldDefinitions } from "@/features/ai-fields/field-definition-service";
import { runPaperAnalysis } from "@/features/ai-fields/run-paper-analysis";
import {
  generateChineseTitle,
  parseFromPdf,
  parseFromUrl,
} from "./parse-paper";
import type { Paper, PaperInput } from "@/types/paper";
import { startTranslatePdfAction } from "./translate-pdf-action";
import { uploadPaperFile } from "@/lib/storage/paper-files";
import { paperTitleMatches } from "@/lib/papers/pdf-discovery";
import { validPaperId } from "./attach-pdf";
import { completePaperMetadata } from "./complete-paper-metadata";
import { buildPaperSearchIndexFromBuffer } from "@/lib/papers/paper-search-index";
import { importPaper, type ImportResult } from "./import-paper";

function scheduleSearchIndex(paperId: string, title: string, buffer: ArrayBuffer): void {
  after(async () => {
    try {
      await buildPaperSearchIndexFromBuffer(paperId, title, buffer);
    } catch (error) {
      console.error("论文全文索引建立失败", { paperId, error });
    }
  });
}

function clearPdfState(values: Paper["ai_values"]): Paper["ai_values"] {
  const result = { ...values };
  for (const key of Object.keys(result)) {
    if (key.startsWith("__pdf_") || key.startsWith("__translated_pdf_") || key.startsWith("__paper_framework")) {
      delete result[key];
    }
  }
  return result;
}

function missingMetadataWarning(parsed: Awaited<ReturnType<typeof parseFromPdf>>): string | undefined {
  const missing = [
    !parsed.chinese_title && "中文简要标题",
    !parsed.publication_source && "来源",
    parsed.paper_types.length === 0 && "类型",
    !/^\d{4}-\d{2}/.test(parsed.published_at ?? "") && "发布时间（年-月）",
  ].filter(Boolean);
  return [parsed.warning, missing.length ? `未能从原文可靠识别：${missing.join("、")}` : null]
    .filter(Boolean).join("；") || undefined;
}

export async function addPaperFromUrl(formData: FormData): Promise<ImportResult> {
  const url = formData.get("url");
  if (typeof url !== "string" || !url.trim()) throw new Error("请输入论文链接");
  return importPaper(url.trim());
}

export async function addPaperFromPdf(formData: FormData): Promise<ImportResult> {
  const file = formData.get("file");
  if (!(file instanceof File)) throw new Error("请选择 PDF 文件");
  return importPaper(file);
}

export async function retryPaperPdfDiscoveryAction(
  id: string,
): Promise<{ found: boolean; message: string }> {
  if (!validPaperId(id)) throw new Error("论文 ID 无效");
  const paper = await paperService.getPaper(id);
  if (!paper) throw new Error("论文不存在或无权访问");
  if (paper.pdf_source) return { found: true, message: "这篇论文已经有可读 PDF。" };
  if (!paper.website_url) return { found: false, message: "缺少论文网页或 DOI，无法自动寻找公开版本。" };

  const parsed = await parseFromUrl(paper.website_url);
  if (!parsed.pdf_buffer) {
    const reason = parsed.pdf_issue ?? "仍未找到可直接读取且与论文标题匹配的 PDF。";
    await paperService.updatePaper(id, {
      ai_values: { ...clearPdfState(paper.ai_values), __pdf_import_reason: reason },
    });
    revalidatePath(`/papers/${id}`);
    return { found: false, message: reason };
  }

  const source = await uploadPaperFile(id, "original", parsed.pdf_buffer, "application/pdf");
  await paperService.updatePaper(id, {
    pdf_source: source,
    website_url: parsed.website_url ?? paper.website_url,
    ai_values: {
      ...clearPdfState(paper.ai_values),
      ...(parsed.original_url ? { __original_import_url: parsed.original_url } : {}),
      __pdf_source_label: parsed.pdf_discovery_label ?? "自动找到的公开版本",
    },
  });
  scheduleSearchIndex(id, paper.title, parsed.pdf_buffer);
  try { await startTranslatePdfAction(id); } catch { /* 阅读页可再次启动。 */ }
  revalidatePath("/library");
  revalidatePath(`/papers/${id}`);
  return { found: true, message: `已找到并附加${parsed.pdf_discovery_label ?? "公开 PDF"}。` };
}

export async function attachPdfFromUrlAction(
  id: string,
  formData: FormData,
): Promise<{ source: string; message: string }> {
  if (!validPaperId(id)) throw new Error("论文 ID 无效");
  const value = formData.get("url");
  if (typeof value !== "string" || !value.trim()) throw new Error("请输入新的论文网址或 PDF 直链");
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error("网址格式不正确");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("网址必须以 http:// 或 https:// 开头");

  const paper = await paperService.getPaper(id);
  if (!paper) throw new Error("论文不存在或无权访问");
  const parsed = await parseFromUrl(url.toString());
  if (!parsed.pdf_buffer) {
    throw new Error(parsed.pdf_issue ?? "这个网址没有提供可直接读取的 PDF，请尝试 PDF 直链或其他作者版本。");
  }
  if (!paperTitleMatches(paper.title, parsed.title, parsed.raw_text)) {
    throw new Error("这个网址中的 PDF 标题与当前论文不匹配，未进行替换。");
  }

  const source = await uploadPaperFile(id, "original", parsed.pdf_buffer, "application/pdf");
  await paperService.updatePaper(id, {
    pdf_source: source,
    website_url: parsed.website_url ?? url.toString(),
    ai_values: {
      ...clearPdfState(paper.ai_values),
      ...(paper.website_url ? { __previous_website_url: paper.website_url } : {}),
      __pdf_source_label: parsed.pdf_discovery_label ?? "手动提供的新网址",
    },
  });
  scheduleSearchIndex(id, paper.title, parsed.pdf_buffer);
  try { await startTranslatePdfAction(id); } catch { /* PDF 已成功附加；翻译可在阅读页重试。 */ }
  revalidatePath("/library");
  revalidatePath(`/papers/${id}`);
  return { source, message: "新网址中的 PDF 已附加到当前论文。" };
}

export async function completePaperMetadataAction(
  id: string,
): Promise<{ paper: Paper; warning?: string; updated: boolean }> {
  const { paper, parsed, updated } = await completePaperMetadata(id);
  if (updated) {
    revalidatePath("/library");
    revalidatePath(`/papers/${id}`);
  }
  return { paper, warning: missingMetadataWarning(parsed), updated };
}

export async function updatePaperAction(
  id: string,
  input: Partial<PaperInput>,
): Promise<void> {
  await paperService.updatePaper(id, input);
  revalidatePath("/library");
  revalidatePath(`/papers/${id}`);
}

export async function updateReadingStatusAction(id: string, status: PaperInput["reading_status"]): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(id) || !status || !["To Read", "Reading", "Read", "Archived"].includes(status)) throw new Error("阅读状态无效");
  const { error } = await (await getServerClient()).from(TABLES.papers).update({ reading_status: status }).eq("id", id);
  if (error) throw new Error(error.message);
  // Library/详情页均是动态读取；客户端可在后台刷新，不阻塞状态选择。
}

export async function deletePaperAction(id: string): Promise<void> {
  await paperService.deletePaper(id);
  revalidatePath("/library");
}

export async function deletePapersAction(ids: string[]): Promise<number> {
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length === 0 || uniqueIds.length > 100) {
    throw new Error("请选择 1–100 篇论文");
  }
  if (uniqueIds.some((id) => !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))) {
    throw new Error("论文 ID 无效");
  }

  const { data, error } = await (await getServerClient())
    .from(TABLES.papers)
    .delete()
    .in("id", uniqueIds)
    .select("id");
  if (error) throw new Error(error.message);
  revalidatePath("/library");
  revalidatePath("/projects");
  revalidatePath("/cards");
  return data?.length ?? 0;
}

export async function setPaperProjectsAction(
  id: string,
  projectIds: string[],
): Promise<void> {
  await paperService.setPaperProjects(id, projectIds);
  revalidatePath(`/papers/${id}`);
  revalidatePath("/projects");
  revalidatePath("/library");
}

export async function generateChineseTitleAction(id: string): Promise<void> {
  const paper = await paperService.getPaper(id);
  if (!paper) throw new Error("论文不存在");
  if (!paper.title) throw new Error("论文缺少标题，无法生成中文标题");

  try {
    const chineseTitle = await generateChineseTitle(paper.title);
    await paperService.updatePaper(id, { chinese_title: chineseTitle });
    revalidatePath(`/papers/${id}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("Insufficient Balance") || message.includes("402")) {
      throw new Error("AI 余额不足，无法生成中文标题");
    }
    throw new Error(`生成中文标题失败：${message}`);
  }
}

export async function reanalyzePaperAction(
  id: string,
  mode: "missing" | "all" = "missing",
): Promise<void> {
  const paper = await paperService.getPaper(id);
  if (!paper) throw new Error("论文不存在");

  try {
    await ensureDefaultFieldDefinitions();
    const fields = (await listFieldDefinitions()).filter((field) => {
      if (!field.enabled) return false;
      if (mode === "all") return true;
      const value = paper.ai_values[field.id];
      return value === undefined ||
        (Array.isArray(value) ? value.length === 0 : value.trim() === "");
    });
    if (fields.length === 0) return;
    const projects = await projectService.listProjects();
    const relevantProjects = projects.filter((project) =>
      paper.project_ids.includes(project.id),
    );

    const results = await runPaperAnalysis(paper, fields, relevantProjects);
    await paperService.updatePaper(id, {
      ai_values: { ...paper.ai_values, ...results },
    });
    revalidatePath(`/papers/${id}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("Insufficient Balance") || message.includes("402")) {
      throw new Error("AI 余额不足，无法重新分析");
    }
    throw new Error(`重新分析失败：${message}`);
  }
}
