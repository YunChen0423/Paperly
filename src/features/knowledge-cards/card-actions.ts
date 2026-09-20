"use server";

import { revalidatePath } from "next/cache";
import { generateText, type ChatMessage } from "@/lib/ai/client";
import { AI_SYSTEM_PROMPT, buildMakeCardPrompt } from "@/lib/ai/prompts";
import * as cardService from "./knowledge-card-service";
import * as highlightService from "@/features/highlights/highlight-service";
import type { KnowledgeCardInput } from "@/types/knowledge-card";
import type { HighlightPosition } from "@/types/highlight";

function parseJsonObject(text: string): Record<string, unknown> | null {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

export async function generateCardDraftAction(
  sourceText: string,
): Promise<{ title: string; content: string }> {
  try {
    const messages: ChatMessage[] = [
      { role: "system", content: AI_SYSTEM_PROMPT },
      { role: "user", content: buildMakeCardPrompt(sourceText) },
    ];
    const raw = await generateText(messages);
    const obj = parseJsonObject(raw);
    if (!obj) return { title: "", content: "" };
    return {
      title: typeof obj.title === "string" ? obj.title : "",
      content: typeof obj.content === "string" ? obj.content : "",
    };
  } catch {
    // AI 不可用时返回空草稿，由用户手动填写
    return { title: "", content: "" };
  }
}

export async function createCardAction(input: KnowledgeCardInput): Promise<string> {
  const card = await cardService.createCard(input);
  revalidatePath("/cards");
  return card.id;
}

export async function createCardFromSelectionAction(
  input: KnowledgeCardInput & { paper_id: string; source_text: string; source_page: number },
  position: HighlightPosition,
): Promise<{ cardId: string; highlightId: string }> {
  const highlight = await highlightService.createHighlight({
    paper_id: input.paper_id,
    text: input.source_text,
    page: input.source_page,
    position,
  });
  try {
    const card = await cardService.createCard({ ...input, highlight_id: highlight.id });
    revalidatePath("/cards");
    return { cardId: card.id, highlightId: highlight.id };
  } catch (error) {
    await highlightService.deleteHighlight(highlight.id);
    throw error;
  }
}

export async function updateCardAction(
  id: string,
  input: Partial<KnowledgeCardInput>,
): Promise<void> {
  await cardService.updateCard(id, input);
  revalidatePath("/cards");
  revalidatePath(`/cards/${id}`);
}

export async function deleteCardAction(id: string): Promise<void> {
  await cardService.deleteCard(id);
  revalidatePath("/cards");
}
