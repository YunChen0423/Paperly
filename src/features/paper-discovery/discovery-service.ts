import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { DiscoverySchemaMissingError, isDiscoverySchemaMissing } from "./discovery-errors";
import { generateText } from "@/lib/ai/client";
import { getAdminClient, getServerClient } from "@/lib/db/client";
import { TABLES, type Database, type PaperDiscoveryTaskRow, type PaperRow } from "@/lib/db/schema";
import type {
  DiscoveryRunResult,
  PaperDiscoveryTask,
  PaperDiscoveryTaskInput,
} from "@/types/paper-discovery";

type DbClient = SupabaseClient<Database>;

type OpenAlexWork = {
  id: string;
  doi: string | null;
  title: string | null;
  display_name: string | null;
  publication_date: string | null;
  type: string | null;
  abstract_inverted_index: Record<string, number[]> | null;
  primary_location: {
    landing_page_url: string | null;
    pdf_url: string | null;
    source: { display_name: string | null } | null;
  } | null;
  best_oa_location: { pdf_url: string | null } | null;
  keywords: { display_name: string; score?: number }[] | null;
};

function asTask(row: PaperDiscoveryTaskRow): PaperDiscoveryTask {
  return row;
}

function ownerScoped<T>(query: T, ownerId: string | null): T {
  const filterable = query as T & {
    eq(column: string, value: string): T;
    is(column: string, value: null): T;
  };
  return ownerId ? filterable.eq("owner_id", ownerId) : filterable.is("owner_id", null);
}

export async function listDiscoveryTasks(): Promise<PaperDiscoveryTask[]> {
  const client = await getServerClient();
  const { data, error } = await client
    .from(TABLES.paperDiscoveryTasks)
    .select("*")
    .order("created_at", { ascending: false });
  if (error) {
    if (isDiscoverySchemaMissing(error)) throw new DiscoverySchemaMissingError();
    throw new Error(error.message);
  }
  return (data ?? []).map(asTask);
}

export async function createDiscoveryTask(input: PaperDiscoveryTaskInput): Promise<PaperDiscoveryTask> {
  const client = await getServerClient();
  const nextRunAt = new Date(Date.now() + input.cadence_days * 86_400_000).toISOString();
  const { data, error } = await client
    .from(TABLES.paperDiscoveryTasks)
    .insert({ ...input, next_run_at: nextRunAt })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return asTask(data);
}

export async function updateDiscoveryTask(
  id: string,
  input: Partial<PaperDiscoveryTaskInput>,
): Promise<PaperDiscoveryTask> {
  const client = await getServerClient();
  const patch: Partial<PaperDiscoveryTaskRow> = { ...input };
  if (input.cadence_days !== undefined) {
    patch.next_run_at = new Date(Date.now() + input.cadence_days * 86_400_000).toISOString();
  }
  const { data, error } = await client
    .from(TABLES.paperDiscoveryTasks)
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return asTask(data);
}

export async function deleteDiscoveryTask(id: string): Promise<void> {
  const client = await getServerClient();
  const { error } = await client.from(TABLES.paperDiscoveryTasks).delete().eq("id", id);
  if (error) throw new Error(error.message);
}

function compactSearchQuery(value: string): string {
  return value
    .replace(/^```(?:text)?\s*|\s*```$/g, "")
    .replace(/^search(?: query)?\s*:\s*/i, "")
    .trim()
    .slice(0, 1200);
}

async function buildOpenAlexQuery(task: PaperDiscoveryTask, background: boolean): Promise<string> {
  const query = await generateText(
    [
      {
        role: "system",
        content: "你负责把用户的论文订阅描述转换成 OpenAlex 英文检索式。只输出检索式，不要解释。可使用大写 AND、OR、NOT 和双引号短语；不要添加日期、数量或站点限定。",
      },
      {
        role: "user",
        content: `搜索提示词：${task.search_prompt}\n筛选标准：${task.classification_criteria}`,
      },
    ],
    {
      maxTokens: 300,
      temperature: 0.1,
      thinking: "disabled",
      quotaUserId: background ? task.owner_id ?? undefined : undefined,
    },
  );
  const compact = compactSearchQuery(query);
  if (!compact) throw new Error("AI 未能生成论文检索式");
  return compact;
}

function abstractText(index: OpenAlexWork["abstract_inverted_index"]): string {
  if (!index) return "";
  const words: { word: string; position: number }[] = [];
  for (const [word, positions] of Object.entries(index)) {
    for (const position of positions) words.push({ word, position });
  }
  return words.sort((a, b) => a.position - b.position).map(({ word }) => word).join(" ");
}

async function searchOpenAlex(
  query: string,
  task: PaperDiscoveryTask,
): Promise<OpenAlexWork[]> {
  const perPage = Math.min(100, Math.max(12, task.paper_limit * 4));
  const previousRun = task.last_run_at ? new Date(task.last_run_at) : new Date(Date.now() - 365 * 86_400_000);
  previousRun.setUTCDate(previousRun.getUTCDate() - 1);
  const params = new URLSearchParams({
    search: query,
    filter: `from_publication_date:${previousRun.toISOString().slice(0, 10)}`,
    "per-page": String(perPage),
    select: "id,doi,title,display_name,publication_date,type,abstract_inverted_index,primary_location,best_oa_location,keywords",
  });
  const headers = new Headers({ Accept: "application/json" });
  if (process.env.OPENALEX_API_KEY) {
    headers.set("Authorization", `Bearer ${process.env.OPENALEX_API_KEY}`);
  }
  const response = await fetch(`https://api.openalex.org/works?${params}`, {
    headers,
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`OpenAlex 检索失败 (${response.status})：${detail.slice(0, 180)}`);
  }
  const payload = (await response.json()) as { results?: OpenAlexWork[] };
  return (payload.results ?? []).filter((work) => Boolean(work.title || work.display_name));
}

function parseSelectedIndices(raw: string, maximum: number): { index: number; reason: string }[] {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("AI 筛选结果不是有效 JSON");
  const parsed = JSON.parse(match[0]) as { selected?: { index?: unknown; reason?: unknown }[] };
  const seen = new Set<number>();
  const result: { index: number; reason: string }[] = [];
  for (const item of parsed.selected ?? []) {
    const index = Number(item.index);
    if (!Number.isInteger(index) || index < 1 || index > maximum || seen.has(index)) continue;
    seen.add(index);
    result.push({ index, reason: typeof item.reason === "string" ? item.reason.slice(0, 300) : "符合筛选标准" });
  }
  return result;
}

async function selectWorks(
  task: PaperDiscoveryTask,
  works: OpenAlexWork[],
  background: boolean,
): Promise<{ work: OpenAlexWork; reason: string }[]> {
  if (works.length === 0) return [];
  const candidates = works.map((work, index) => ({
    index: index + 1,
    title: work.title || work.display_name || "",
    date: work.publication_date,
    source: work.primary_location?.source?.display_name,
    abstract: abstractText(work.abstract_inverted_index).slice(0, 900),
    keywords: (work.keywords ?? []).slice(0, 8).map((keyword) => keyword.display_name),
  }));
  const raw = await generateText(
    [
      {
        role: "system",
        content: "你是严格的学术论文筛选器。只能依据候选元数据判断，不得补造信息。返回 JSON：{\"selected\":[{\"index\":1,\"reason\":\"一句中文理由\"}]}。不符合或信息不足的候选不要选择。",
      },
      {
        role: "user",
        content: [
          `用户搜索目标：${task.search_prompt}`,
          `分类与筛选标准：${task.classification_criteria}`,
          `最多选择 ${task.paper_limit} 篇。`,
          `候选：${JSON.stringify(candidates)}`,
        ].join("\n"),
      },
    ],
    {
      maxTokens: 1600,
      temperature: 0.1,
      thinking: "disabled",
      quotaUserId: background ? task.owner_id ?? undefined : undefined,
    },
  );
  return parseSelectedIndices(raw, works.length)
    .slice(0, task.paper_limit)
    .map((selection) => ({ work: works[selection.index - 1], reason: selection.reason }));
}

function normalizedTitle(title: string): string {
  return title.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function normalizedDoi(value: string | null): string | null {
  const match = value?.match(/(?:doi\.org\/|doi:\s*)?(10\.\d{4,9}\/[^\s?#]+)/i);
  return match ? match[1].replace(/[.,;]+$/, "").toLocaleLowerCase() : null;
}

function paperType(work: OpenAlexWork): string[] {
  return work.type === "review" ? ["文献综述"] : [];
}

async function addSelectedWorks(
  client: DbClient,
  task: PaperDiscoveryTask,
  selections: { work: OpenAlexWork; reason: string }[],
): Promise<{ added: number; skippedDuplicates: number }> {
  let existingQuery = client.from(TABLES.papers).select("id,title,website_url,pdf_source");
  existingQuery = ownerScoped(existingQuery, task.owner_id);
  const { data: existing, error: existingError } = await existingQuery;
  if (existingError) throw new Error(existingError.message);

  const titles = new Set((existing ?? []).map((paper) => normalizedTitle(paper.title)));
  const dois = new Set((existing ?? []).map((paper) => normalizedDoi(paper.website_url)).filter(Boolean));
  const sources = new Set((existing ?? []).map((paper) => paper.pdf_source).filter(Boolean));
  let added = 0;
  let skippedDuplicates = 0;

  for (const { work, reason } of selections) {
    const title = (work.title || work.display_name || "").trim();
    const doi = normalizedDoi(work.doi);
    const pdfSource = work.best_oa_location?.pdf_url || work.primary_location?.pdf_url || null;
    if (titles.has(normalizedTitle(title)) || (doi && dois.has(doi)) || (pdfSource && sources.has(pdfSource))) {
      skippedDuplicates += 1;
      continue;
    }

    const paperId = crypto.randomUUID();
    const websiteUrl = work.doi || work.primary_location?.landing_page_url || work.id;
    const insert: Partial<PaperRow> = {
      id: paperId,
      owner_id: task.owner_id,
      title,
      website_url: websiteUrl,
      pdf_source: pdfSource,
      publication_source: work.primary_location?.source?.display_name ?? "OpenAlex",
      published_at: work.publication_date,
      keywords: (work.keywords ?? []).slice(0, 10).map((keyword) => keyword.display_name),
      paper_types: paperType(work),
      reading_status: "To Read",
      ai_values: {
        __discovery_task_id: task.id,
        __discovery_match_reason: reason,
        __openalex_id: work.id,
      },
    };
    const { error: paperError } = await client.from(TABLES.papers).insert(insert);
    if (paperError) throw new Error(paperError.message);
    const { error: linkError } = await client.from(TABLES.paperProjects).insert({
      paper_id: paperId,
      project_id: task.project_id,
      owner_id: task.owner_id,
    });
    if (linkError) {
      await client.from(TABLES.papers).delete().eq("id", paperId);
      throw new Error(linkError.message);
    }
    titles.add(normalizedTitle(title));
    if (doi) dois.add(doi);
    if (pdfSource) sources.add(pdfSource);
    added += 1;
  }
  return { added, skippedDuplicates };
}

async function setRunFailure(client: DbClient, task: PaperDiscoveryTask, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : "未知错误";
  await ownerScoped(
    client.from(TABLES.paperDiscoveryTasks).update({
      last_status: "failed",
      last_error: message.slice(0, 1000),
      next_run_at: new Date(Date.now() + 86_400_000).toISOString(),
    }).eq("id", task.id),
    task.owner_id,
  );
}

export async function runDiscoveryTask(
  id: string,
  options: { client?: DbClient; background?: boolean } = {},
): Promise<DiscoveryRunResult> {
  const client = options.client ?? await getServerClient();
  const taskQuery = client.from(TABLES.paperDiscoveryTasks).select("*").eq("id", id);
  const { data: taskRow, error: taskError } = await taskQuery.maybeSingle();
  if (taskError) throw new Error(taskError.message);
  if (!taskRow) throw new Error("自动搜论文任务不存在或无权访问");
  const task = asTask(taskRow);
  const staleBefore = new Date(Date.now() - 30 * 60_000).toISOString();
  let claimQuery = client.from(TABLES.paperDiscoveryTasks).update({
    last_status: "running",
    last_error: null,
    last_run_at: new Date().toISOString(),
  }).eq("id", id).or(`last_status.neq.running,last_run_at.is.null,last_run_at.lt.${staleBefore}`).select("*");
  claimQuery = ownerScoped(claimQuery, task.owner_id);
  const { data: claimed, error: claimError } = await claimQuery.maybeSingle();
  if (claimError) throw new Error(claimError.message);
  if (!claimed) throw new Error("这个任务正在运行，请稍后再试");

  try {
    const query = await buildOpenAlexQuery(task, options.background === true);
    const works = await searchOpenAlex(query, task);
    const selected = await selectWorks(task, works, options.background === true);
    const imported = await addSelectedWorks(client, task, selected);
    const result = {
      considered: works.length,
      added: imported.added,
      skippedDuplicates: imported.skippedDuplicates,
    };
    const nextRunAt = new Date(Date.now() + task.cadence_days * 86_400_000).toISOString();
    const { error: finishError } = await ownerScoped(
      client.from(TABLES.paperDiscoveryTasks).update({
        last_status: "success",
        last_error: null,
        next_run_at: nextRunAt,
        last_considered_count: result.considered,
        last_added_count: result.added,
      }).eq("id", task.id),
      task.owner_id,
    );
    if (finishError) throw new Error(finishError.message);
    return result;
  } catch (error) {
    await setRunFailure(client, task, error);
    throw error;
  }
}

export async function runDueDiscoveryTasks(): Promise<{
  completed: number;
  failed: number;
  results: { id: string; result?: DiscoveryRunResult; error?: string }[];
}> {
  const client = getAdminClient();
  const { data, error } = await client
    .from(TABLES.paperDiscoveryTasks)
    .select("id")
    .eq("enabled", true)
    .lte("next_run_at", new Date().toISOString())
    .order("next_run_at", { ascending: true })
    .limit(10);
  if (error) throw new Error(error.message);
  const results: { id: string; result?: DiscoveryRunResult; error?: string }[] = [];
  for (const task of data ?? []) {
    try {
      results.push({ id: task.id, result: await runDiscoveryTask(task.id, { client, background: true }) });
    } catch (runError) {
      results.push({ id: task.id, error: runError instanceof Error ? runError.message : "未知错误" });
    }
  }
  return {
    completed: results.filter((item) => item.result).length,
    failed: results.filter((item) => item.error).length,
    results,
  };
}
