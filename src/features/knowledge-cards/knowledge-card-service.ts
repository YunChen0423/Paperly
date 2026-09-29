import { getServerClient } from "@/lib/db/client";
import { TABLES, type KnowledgeCardRow } from "@/lib/db/schema";
import type { KnowledgeCard, KnowledgeCardInput } from "@/types/knowledge-card";

function mapCard(row: KnowledgeCardRow, projectIds: string[]): KnowledgeCard {
  return { ...row, project_ids: projectIds };
}

async function fetchProjectLinks(): Promise<Map<string, string[]>> {
  const client = await getServerClient();
  const { data, error } = await client
    .from(TABLES.knowledgeCardProjects)
    .select("*");
  if (error) throw new Error(error.message);

  const map = new Map<string, string[]>();
  for (const link of data ?? []) {
    const list = map.get(link.knowledge_card_id) ?? [];
    list.push(link.project_id);
    map.set(link.knowledge_card_id, list);
  }
  return map;
}

async function fetchProjectIds(cardId: string): Promise<string[]> {
  const client = await getServerClient();
  const { data, error } = await client
    .from(TABLES.knowledgeCardProjects)
    .select("project_id")
    .eq("knowledge_card_id", cardId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((link) => link.project_id);
}

async function setCardProjects(cardId: string, projectIds: string[]): Promise<void> {
  const client = await getServerClient();
  await client.from(TABLES.knowledgeCardProjects).delete().eq("knowledge_card_id", cardId);

  if (projectIds.length > 0) {
    const rows = projectIds.map((projectId) => ({
      knowledge_card_id: cardId,
      project_id: projectId,
    }));
    const { error } = await client.from(TABLES.knowledgeCardProjects).insert(rows);
    if (error) throw new Error(error.message);
  }
}

export async function listCards(): Promise<KnowledgeCard[]> {
  const client = await getServerClient();
  const { data: rows, error } = await client
    .from(TABLES.knowledgeCards)
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);

  const links = await fetchProjectLinks();
  return (rows ?? []).map((row) => mapCard(row, links.get(row.id) ?? []));
}

export async function listCardsForPaper(paperId: string): Promise<KnowledgeCard[]> {
  const client = await getServerClient();
  const { data: rows, error } = await client.from(TABLES.knowledgeCards).select("*").eq("paper_id", paperId).order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  const links = rows?.length ? await fetchProjectLinks() : new Map<string, string[]>();
  return (rows ?? []).map((row) => mapCard(row, links.get(row.id) ?? []));
}

export async function getCard(id: string): Promise<KnowledgeCard | null> {
  const client = await getServerClient();
  const { data: row, error } = await client
    .from(TABLES.knowledgeCards)
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) return null;

  const projectIds = await fetchProjectIds(id);
  return mapCard(row, projectIds);
}

export async function createCard(input: KnowledgeCardInput): Promise<KnowledgeCard> {
  const client = await getServerClient();
  const { data: row, error } = await client
    .from(TABLES.knowledgeCards)
    .insert({
      title: input.title,
      content: input.content,
      paper_id: input.paper_id ?? null,
      highlight_id: input.highlight_id ?? null,
      source_text: input.source_text ?? null,
      source_page: input.source_page ?? null,
      tags: input.tags ?? [],
    })
    .select("*")
    .single();
  if (error) throw new Error(error.message);

  const projectIds = input.project_ids ?? [];
  if (projectIds.length > 0) {
    await setCardProjects(row.id, projectIds);
  }

  return mapCard(row, projectIds);
}

export async function updateCard(
  id: string,
  input: Partial<KnowledgeCardInput>,
): Promise<KnowledgeCard> {
  const client = await getServerClient();
  const patch: Partial<KnowledgeCardRow> = {};
  if (input.title !== undefined) patch.title = input.title;
  if (input.content !== undefined) patch.content = input.content;
  if (input.paper_id !== undefined) patch.paper_id = input.paper_id;
  if (input.highlight_id !== undefined) patch.highlight_id = input.highlight_id;
  if (input.source_text !== undefined) patch.source_text = input.source_text;
  if (input.source_page !== undefined) patch.source_page = input.source_page;
  if (input.tags !== undefined) patch.tags = input.tags;

  const { data: row, error } = await client
    .from(TABLES.knowledgeCards)
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);

  if (input.project_ids !== undefined) {
    await setCardProjects(id, input.project_ids);
  }

  const projectIds =
    input.project_ids !== undefined ? input.project_ids : await fetchProjectIds(id);
  return mapCard(row, projectIds);
}

export async function deleteCard(id: string): Promise<void> {
  const client = await getServerClient();
  const { error } = await client.from(TABLES.knowledgeCards).delete().eq("id", id);
  if (error) throw new Error(error.message);
}
