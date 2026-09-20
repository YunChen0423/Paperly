"use server";

import { revalidatePath } from "next/cache";
import * as paperService from "@/features/papers/paper-service";
import * as projectService from "@/features/projects/project-service";
import * as fieldService from "./field-definition-service";
import { buildPaperContext, runAIField } from "./run-ai-field";
import type { FieldDefinitionInput } from "@/types/ai-field";
import { richTextPlainText } from "@/lib/rich-text";

export async function runFieldAction(
  paperId: string,
  fieldId: string,
): Promise<void> {
  const paper = await paperService.getPaper(paperId);
  if (!paper) throw new Error("论文不存在");
  const field = await fieldService.getFieldDefinition(fieldId);
  if (!field) throw new Error("字段不存在");

  const projects = await projectService.listProjects();
  const relevantProjects = projects.filter((project) =>
    paper.project_ids.includes(project.id),
  );
  const value = await runAIField(paper, field, relevantProjects);

  await paperService.updatePaper(paperId, {
    ai_values: { ...paper.ai_values, [fieldId]: value },
  });
  revalidatePath(`/papers/${paperId}`);
}

/** 只填充尚未生成的核心内容，保留用户已编辑的笔记。 */
export async function runMissingFieldsAction(paperId: string): Promise<{ generated: number; total: number; failed: string[] }> {
  const paper = await paperService.getPaper(paperId);
  if (!paper) throw new Error("论文不存在");
  const fields = (await fieldService.listFieldDefinitions()).filter(field => {
    const value = paper.ai_values[field.id];
    return field.enabled && (!value || (typeof value === "string" ? !richTextPlainText(value).trim() : value.length === 0));
  });
  if (!fields.length) return { generated: 0, total: 0, failed: [] };
  const projects = (await projectService.listProjects()).filter(project => paper.project_ids.includes(project.id));
  const context = await buildPaperContext(paper, projects);
  if (paper.pdf_source && (context.split("论文正文（节选）：\n")[1] ?? "").trim().length < 150) {
    throw new Error("PDF 正文暂时无法提取，尚未调用 AI；请检查 PDF 来源后重试。");
  }
  const generated: Record<string, string | string[]> = {};
  const failed: string[] = [];
  for (const field of fields) {
    try {
      generated[field.id] = await runAIField(paper, field, projects, context);
    } catch {
      failed.push(field.name);
    }
  }
  if (Object.keys(generated).length) {
    const latest = await paperService.getPaper(paperId);
    if (!latest) throw new Error("论文已不存在");
    await paperService.updatePaper(paperId, { ai_values: { ...latest.ai_values, ...generated } });
    revalidatePath(`/papers/${paperId}`);
  }
  return { generated: Object.keys(generated).length, total: fields.length, failed };
}

export async function editFieldValueAction(
  paperId: string,
  fieldId: string,
  value: string | string[],
): Promise<void> {
  const paper = await paperService.getPaper(paperId);
  if (!paper) throw new Error("论文不存在");

  await paperService.updatePaper(paperId, {
    ai_values: { ...paper.ai_values, [fieldId]: value },
  });
  revalidatePath(`/papers/${paperId}`);
}

export async function createFieldDefinitionAction(
  input: FieldDefinitionInput,
): Promise<void> {
  await fieldService.createFieldDefinition(input);
  revalidatePath("/settings/ai-fields");
}

export async function updateFieldDefinitionAction(
  id: string,
  input: Partial<FieldDefinitionInput>,
): Promise<void> {
  await fieldService.updateFieldDefinition(id, input);
  revalidatePath("/settings/ai-fields");
}

export async function deleteFieldDefinitionAction(id: string): Promise<void> {
  await fieldService.deleteFieldDefinition(id);
  revalidatePath("/settings/ai-fields");
}

export async function reorderFieldDefinitionsAction(
  orderedIds: string[],
): Promise<void> {
  await fieldService.reorderFieldDefinitions(orderedIds);
  revalidatePath("/settings/ai-fields");
}
