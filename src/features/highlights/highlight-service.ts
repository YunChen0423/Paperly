import { getServerClient } from "@/lib/db/client";
import { TABLES } from "@/lib/db/schema";
import type { Highlight, HighlightInput } from "@/types/highlight";

export async function getHighlight(id: string): Promise<Highlight | null> {
  const client = await getServerClient();
  const { data, error } = await client
    .from(TABLES.highlights)
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

export async function listHighlights(paperId: string): Promise<Highlight[]> {
  const client = await getServerClient();
  const { data, error } = await client
    .from(TABLES.highlights)
    .select("*")
    .eq("paper_id", paperId)
    .order("page", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function listAllHighlights(): Promise<Highlight[]> {
  const client = await getServerClient();
  const { data, error } = await client
    .from(TABLES.highlights)
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function listCardHighlightTexts(ids: string[]): Promise<Record<string, string>> {
  if (ids.length === 0) return {};
  const client = await getServerClient();
  const texts: Record<string, string> = {};
  for (let offset = 0; offset < ids.length; offset += 80) {
    const { data, error } = await client.from(TABLES.highlights).select("id,text").in("id", ids.slice(offset, offset + 80));
    if (error) throw new Error(error.message);
    for (const highlight of data ?? []) texts[highlight.id] = highlight.text;
  }
  return texts;
}

export async function createHighlight(input: HighlightInput): Promise<Highlight> {
  const client = await getServerClient();
  const { data, error } = await client
    .from(TABLES.highlights)
    .insert({
      paper_id: input.paper_id,
      text: input.text,
      page: input.page,
      position: input.position ?? null,
      note: input.note ?? null,
    })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function updateHighlight(
  id: string,
  input: Partial<Pick<Highlight, "text" | "note" | "page" | "position">>,
): Promise<Highlight> {
  const client = await getServerClient();
  const { data, error } = await client
    .from(TABLES.highlights)
    .update(input)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function deleteHighlight(id: string): Promise<void> {
  const client = await getServerClient();
  const { error } = await client.from(TABLES.highlights).delete().eq("id", id);
  if (error) throw new Error(error.message);
}
