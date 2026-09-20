"use server";

import { revalidatePath } from "next/cache";
import * as highlightService from "./highlight-service";
import type { Highlight, HighlightInput } from "@/types/highlight";

export async function createHighlightAction(
  input: HighlightInput,
): Promise<Highlight> {
  const highlight = await highlightService.createHighlight(input);
  revalidatePath(`/papers/${input.paper_id}/read`);
  return highlight;
}

export async function updateHighlightAction(
  id: string,
  input: Partial<Pick<HighlightInput, "text" | "note" | "page" | "position">>,
  paperId: string,
): Promise<Highlight> {
  const highlight = await highlightService.updateHighlight(id, input);
  revalidatePath(`/papers/${paperId}/read`);
  return highlight;
}

export async function deleteHighlightAction(
  id: string,
  paperId: string,
): Promise<void> {
  await highlightService.deleteHighlight(id);
  revalidatePath(`/papers/${paperId}/read`);
}
