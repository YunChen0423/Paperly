import type { Paper } from "@/types/paper";
import type { Project } from "@/types/project";
import type { FieldDefinition } from "@/types/ai-field";
import { buildPaperContext, runAIField } from "./run-ai-field";

/**
 * 按当前启用的 FieldDefinitions 重新生成整篇论文的 AI 值。
 * 单字段失败只影响该字段，不使整篇分析失败。
 */
export async function runPaperAnalysis(
  paper: Paper,
  fieldDefinitions: FieldDefinition[],
  projects: Project[],
): Promise<Record<string, string | string[]>> {
  const result: Record<string, string | string[]> = {};
  const context = await buildPaperContext(paper, projects);

  for (const field of fieldDefinitions) {
    try {
      result[field.id] = await runAIField(paper, field, projects, context);
    } catch (error) {
      console.error(`[run-paper-analysis] 字段 ${field.id} 生成失败`, error);
    }
  }

  return result;
}
