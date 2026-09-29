import { getServerClient } from "@/lib/db/client";
import { TABLES, type PaperRow } from "@/lib/db/schema";
import type { Paper, PaperInput } from "@/types/paper";
import { normalizePublicationSource } from "@/lib/papers/publication-source";

function mapPaperRow(row: PaperRow, projectIds: string[]): Paper {
  return { ...row, publication_source: normalizePublicationSource(row.publication_source), project_ids: projectIds };
}

async function fetchProjectLinks(): Promise<Map<string, string[]>> {
  const client = await getServerClient();
  const { data, error } = await client.from(TABLES.paperProjects).select("*");
  if (error) throw new Error(error.message);

  const map = new Map<string, string[]>();
  for (const link of data ?? []) {
    const list = map.get(link.paper_id) ?? [];
    list.push(link.project_id);
    map.set(link.paper_id, list);
  }
  return map;
}

async function fetchProjectIds(paperId: string): Promise<string[]> {
  const client = await getServerClient();
  const { data, error } = await client
    .from(TABLES.paperProjects)
    .select("project_id")
    .eq("paper_id", paperId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((link) => link.project_id);
}

export async function listPapers(): Promise<Paper[]> {
  const client = await getServerClient();
  const [{ data: rows, error }, links] = await Promise.all([
    client.from(TABLES.papers).select("*").order("created_at", { ascending: false }),
    fetchProjectLinks(),
  ]);
  if (error) throw new Error(error.message);

  return (rows ?? []).map((row) => mapPaperRow(row, links.get(row.id) ?? []));
}

export async function getPaper(id: string): Promise<Paper | null> {
  const client = await getServerClient();
  const [{ data: row, error }, projectIds] = await Promise.all([
    client.from(TABLES.papers).select("*").eq("id", id).maybeSingle(),
    fetchProjectIds(id),
  ]);
  if (error) throw new Error(error.message);
  if (!row) return null;

  return mapPaperRow(row, projectIds);
}

function normalizedTitle(title: string): string {
  return title.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function doiFromUrl(url: string | null): string | null {
  const match = url?.match(/(?:doi\.org\/|doi:\s*)(10\.\d{4,9}\/[^\s?#]+)/i);
  return match ? match[1].replace(/[.,;]+$/, "").toLocaleLowerCase() : null;
}

export async function findDuplicatePaper(input: {
  title: string;
  website_url: string | null;
  pdf_source?: string | null;
}): Promise<Pick<Paper, "id" | "title" | "created_at"> | null> {
  const client = await getServerClient();
  const { data, error } = await client
    .from(TABLES.papers)
    .select("id,title,created_at,website_url,pdf_source")
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  const title = normalizedTitle(input.title);
  const doi = doiFromUrl(input.website_url);
  const found = (data ?? []).find((paper) =>
    (title.length > 8 && normalizedTitle(paper.title) === title) ||
    (doi && doiFromUrl(paper.website_url) === doi && (!title || normalizedTitle(paper.title) === title)) ||
    (input.pdf_source && paper.pdf_source === input.pdf_source)
  );
  return found ? { id: found.id, title: found.title, created_at: found.created_at } : null;
}

export async function createPaper(input: PaperInput): Promise<Paper> {
  const client = await getServerClient();
  const insert: Partial<PaperRow> = {
    ...(input.id ? { id: input.id } : {}),
    title: input.title,
    chinese_title: input.chinese_title ?? null,
    website_url: input.website_url ?? null,
    pdf_source: input.pdf_source ?? null,
    publication_source: normalizePublicationSource(input.publication_source),
    paper_types: input.paper_types ?? [],
    published_at: input.published_at ?? null,
    keywords: input.keywords ?? [],
    reading_status: input.reading_status ?? "To Read",
    my_notes: input.my_notes ?? null,
    ai_values: input.ai_values ?? {},
  };

  const { data: row, error } = await client
    .from(TABLES.papers)
    .insert(insert)
    .select("*")
    .single();
  if (error) throw new Error(error.message);

  const projectIds = input.project_ids ?? [];
  if (projectIds.length > 0) {
    await setPaperProjects(row.id, projectIds);
  }

  return mapPaperRow(row, projectIds);
}

export async function updatePaper(
  id: string,
  input: Partial<PaperInput>,
): Promise<Paper> {
  const client = await getServerClient();
  const patch: Partial<PaperRow> = {};
  if (input.title !== undefined) patch.title = input.title;
  if (input.chinese_title !== undefined) patch.chinese_title = input.chinese_title;
  if (input.website_url !== undefined) patch.website_url = input.website_url;
  if (input.pdf_source !== undefined) patch.pdf_source = input.pdf_source;
  if (input.publication_source !== undefined)
    patch.publication_source = normalizePublicationSource(input.publication_source);
  if (input.paper_types !== undefined) patch.paper_types = input.paper_types;
  if (input.published_at !== undefined) patch.published_at = input.published_at;
  if (input.keywords !== undefined) patch.keywords = input.keywords;
  if (input.reading_status !== undefined) patch.reading_status = input.reading_status;
  if (input.my_notes !== undefined) patch.my_notes = input.my_notes;
  if (input.ai_values !== undefined) patch.ai_values = input.ai_values;

  const { data: row, error } = await client
    .from(TABLES.papers)
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);

  if (input.project_ids !== undefined) {
    await setPaperProjects(id, input.project_ids);
  }

  const projectIds =
    input.project_ids !== undefined ? input.project_ids : await fetchProjectIds(id);
  return mapPaperRow(row, projectIds);
}

export async function setPaperProjects(
  paperId: string,
  projectIds: string[],
): Promise<void> {
  const client = await getServerClient();
  await client.from(TABLES.paperProjects).delete().eq("paper_id", paperId);

  if (projectIds.length > 0) {
    const rows = projectIds.map((projectId) => ({
      paper_id: paperId,
      project_id: projectId,
    }));
    const { error } = await client.from(TABLES.paperProjects).insert(rows);
    if (error) throw new Error(error.message);
  }
}

/**
 * 删除 Paper 时：Highlights 级联删除；KnowledgeCard 的 paper_id / highlight_id 置空，
 * 卡片本体保留（失去回跳来源）。
 */
export async function deletePaper(id: string): Promise<void> {
  const client = await getServerClient();
  const { error } = await client.from(TABLES.papers).delete().eq("id", id);
  if (error) throw new Error(error.message);
}
