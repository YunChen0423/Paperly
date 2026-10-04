"use server";

import { revalidatePath } from "next/cache";
import { getServerClient } from "@/lib/db/client";
import { TABLES } from "@/lib/db/schema";
import * as paperService from "./paper-service";
import * as projectService from "@/features/projects/project-service";
import { ensureDefaultFieldDefinitions, listFieldDefinitions } from "@/features/ai-fields/field-definition-service";
import { runPaperAnalysis } from "@/features/ai-fields/run-paper-analysis";
import {
  completeParsedMetadataWithAi,
  generateChineseTitle,
  parseFromPdf,
  parseFromUrl,
} from "./parse-paper";
import type { Paper, PaperInput } from "@/types/paper";
import { startTranslatePdfAction } from "./translate-pdf-action";
import { uploadPaperFile } from "@/lib/storage/paper-files";

type ImportResult = {
  id: string;
  warning?: string;
  duplicate?: { title: string; addedAt: string };
};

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

function requireCompleteMetadata(parsed: Awaited<ReturnType<typeof parseFromPdf>>): void {
  const warning = missingMetadataWarning(parsed);
  if (warning) {
    throw new Error(`未能完整识别论文信息：${warning}。已自动重试，请确认原文包含这些信息后再试。`);
  }
}

export async function addPaperFromUrl(
  formData: FormData,
): Promise<ImportResult> {
  const url = formData.get("url");
  if (typeof url !== "string" || url.trim() === "") {
    throw new Error("请输入论文链接");
  }

  const parsedLocal = await parseFromUrl(url.trim());
  const duplicate = await paperService.findDuplicatePaper(parsedLocal);
  if (duplicate) {
    return { id: duplicate.id, duplicate: { title: duplicate.title, addedAt: duplicate.created_at } };
  }
  const parsed = await completeParsedMetadataWithAi(parsedLocal);
  if (!parsed.title) throw new Error("未能从网页或 PDF 正文识别原文标题，请检查链接后重试。");
  requireCompleteMetadata(parsed);
  if (parsed.title !== parsedLocal.title) {
    const aiDuplicate = await paperService.findDuplicatePaper(parsed);
    if (aiDuplicate) return { id: aiDuplicate.id, duplicate: { title: aiDuplicate.title, addedAt: aiDuplicate.created_at } };
  }

  // 若从链接下载到了 PDF 全文，上传到 Storage 以获得稳定、可预览的来源
  const paperId = crypto.randomUUID();
  let pdfSource = parsed.pdf_source;
  if (parsed.pdf_buffer) {
    try {
      pdfSource = await uploadPaperFile(paperId, "original", parsed.pdf_buffer, "application/pdf");
    } catch {
      // 上传失败时回退为外部链接
    }
  }

  const paper = await paperService.createPaper({
    id: paperId,
    title: parsed.title,
    chinese_title: parsed.chinese_title,
    website_url: parsed.website_url,
    pdf_source: pdfSource,
    publication_source: parsed.publication_source,
    published_at: parsed.published_at,
    keywords: parsed.keywords,
    paper_types: parsed.paper_types,
  });

  if (paper.pdf_source) {
    try { await startTranslatePdfAction(paper.id); } catch { /* 导入成功不应受后台翻译启动失败影响，详情页会重试。 */ }
  }
  revalidatePath("/library");
  return { id: paper.id, warning: missingMetadataWarning(parsed) };
}

export async function addPaperFromPdf(
  formData: FormData,
): Promise<ImportResult> {
  const file = formData.get("file");
  if (!(file instanceof File)) {
    throw new Error("请选择 PDF 文件");
  }
  if (!file.name.toLowerCase().endsWith(".pdf")) {
    throw new Error("仅支持 PDF 文件");
  }
  if (file.size > 50 * 1024 * 1024) {
    throw new Error("单个 PDF 不能超过 50 MB");
  }

  const buffer = await file.arrayBuffer();
  const parsedLocal = await parseFromPdf("", buffer);
  const duplicate = await paperService.findDuplicatePaper(parsedLocal);
  if (duplicate) {
    return { id: duplicate.id, duplicate: { title: duplicate.title, addedAt: duplicate.created_at } };
  }
  const parsed = await completeParsedMetadataWithAi(parsedLocal);
  if (!parsed.title) throw new Error("未能从 PDF 首页识别原文标题，请检查文件后重试。");
  requireCompleteMetadata(parsed);
  if (parsed.title !== parsedLocal.title) {
    const aiDuplicate = await paperService.findDuplicatePaper(parsed);
    if (aiDuplicate) return { id: aiDuplicate.id, duplicate: { title: aiDuplicate.title, addedAt: aiDuplicate.created_at } };
  }

  const paperId = crypto.randomUUID();
  let pdfSource: string;
  try {
    pdfSource = await uploadPaperFile(paperId, "original", buffer, "application/pdf");
  } catch (error) {
    throw new Error(`PDF 上传失败：${error instanceof Error ? error.message : "未知错误"}`);
  }

  const paper = await paperService.createPaper({
    id: paperId,
    title: parsed.title,
    chinese_title: parsed.chinese_title,
    website_url: parsed.website_url,
    pdf_source: pdfSource,
    publication_source: parsed.publication_source,
    published_at: parsed.published_at,
    keywords: parsed.keywords,
    paper_types: parsed.paper_types,
  });

  try { await startTranslatePdfAction(paper.id); } catch { /* 详情页可再次启动。 */ }
  revalidatePath("/library");
  return { id: paper.id, warning: missingMetadataWarning(parsed) };
}

export async function completePaperMetadataAction(
  id: string,
): Promise<{ paper: Paper; warning?: string; updated: boolean }> {
  const paper = await paperService.getPaper(id);
  if (!paper) throw new Error("论文不存在");
  if (!paper.pdf_source) throw new Error("该论文没有 PDF 来源");

  const parsedLocal = await parseFromPdf(paper.pdf_source, undefined, false, id);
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
  if ((!paper.title || paper.title === "(未命名论文)") && parsed.title) {
    patch.title = parsed.title;
  }
  if (!paper.chinese_title && parsed.chinese_title) patch.chinese_title = parsed.chinese_title;
  if (!paper.website_url && parsed.website_url) patch.website_url = parsed.website_url;
  if (!paper.publication_source && parsed.publication_source) {
    patch.publication_source = parsed.publication_source;
  }
  if (!paper.published_at && parsed.published_at) patch.published_at = parsed.published_at;
  if (paper.keywords.length === 0 && parsed.keywords.length > 0) {
    patch.keywords = parsed.keywords;
  }
  if (paper.paper_types.length === 0 && parsed.paper_types.length > 0) {
    patch.paper_types = parsed.paper_types;
  }

  const updated = Object.keys(patch).length > 0;
  const result = updated ? await paperService.updatePaper(id, patch) : paper;
  if (updated) {
    revalidatePath("/library");
    revalidatePath(`/papers/${id}`);
  }
  return { paper: result, warning: missingMetadataWarning(parsed), updated };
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
