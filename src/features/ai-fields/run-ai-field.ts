import type { Paper } from "@/types/paper";
import type { Project } from "@/types/project";
import type { FieldDefinition, FieldDefinitionType } from "@/types/ai-field";
import { generateText, type ChatMessage } from "@/lib/ai/client";
import { AI_SYSTEM_PROMPT } from "@/lib/ai/prompts";
import { extractPdfText } from "@/lib/pdf/parser";
import { AI_NOTE_LIMIT } from "@/lib/ai/ai-note-format";

const MAX_PDF_TEXT = 12000;

export async function buildPaperContext(
  paper: Paper,
  projects: Project[],
): Promise<string> {
  const parts: string[] = [`标题：${paper.title || "（无）"}`];
  if (paper.chinese_title) parts.push(`中文简要标题：${paper.chinese_title}`);
  if (paper.publication_source) parts.push(`来源：${paper.publication_source}`);
  if (paper.published_at) parts.push(`发布时间：${paper.published_at}`);
  if (paper.keywords.length) parts.push(`关键词：${paper.keywords.join("、")}`);
  if (paper.paper_types.length) parts.push(`类型：${paper.paper_types.join("、")}`);

  if (projects.length) {
    parts.push(
      `关联 Project：\n${projects
        .map((project) => `- ${project.name}：${project.description || ""}`)
        .join("\n")}`,
    );
  }

  if (paper.pdf_source) {
    try {
      const text = await extractPdfText(paper.pdf_source, paper.id);
      parts.push(`论文正文（节选）：\n${text.slice(0, MAX_PDF_TEXT)}`);
    } catch {
      // 正文提取失败时降级为仅元数据
    }
  }

  return parts.join("\n\n");
}

export function normalizeFieldValue(
  raw: string,
  type: FieldDefinitionType,
): string | string[] {
  if (type === "list") {
    const items = raw
      .split(/\n+/)
      .map((line) => line.replace(/^[-*•\d+.)、]\s*/, "").trim())
      .filter(Boolean);
    return items.length ? items : [raw.trim()];
  }
  return raw.trim();
}

/**
 * 单字段生成统一入口。单字段生成与整篇分析都经由本函数。
 */
export async function runAIField(
  paper: Paper,
  field: FieldDefinition,
  projects: Project[],
  preparedContext?: string,
): Promise<string | string[]> {
  const context = preparedContext ?? await buildPaperContext(paper, projects);
  const messages: ChatMessage[] = [
    { role: "system", content: AI_SYSTEM_PROMPT },
    { role: "user", content: `${field.prompt}\n请用简洁中文回答，完整回答（包括 Markdown 符号）严格少于 180 字。句子要完整，不要依赖截断；只保留最关键的信息。\n\n--- 论文信息 ---\n${context}` },
  ];
  for (let attempt = 0; attempt < 3; attempt++) {
    const raw = await generateText(messages, { maxTokens: 600, thinking: "disabled" });
    const value = normalizeFieldValue(raw, field.type);
    const length = Array.from(Array.isArray(value) ? value.join("\n") : value).length;
    if (length <= AI_NOTE_LIMIT) return value;
    messages.push({ role: "assistant", content: raw });
    messages.push({ role: "user", content: `上一版有 ${length} 字，超过 ${AI_NOTE_LIMIT} 字。请重新写一个完整、不截断、含 Markdown 符号总共不超过 180 字的版本。` });
  }
  throw new Error(`AI 连续三次未能生成 ${AI_NOTE_LIMIT} 字以内的完整内容；原内容未被覆盖`);
}
