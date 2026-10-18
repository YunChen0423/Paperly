import { listAllHighlights } from "@/features/highlights/highlight-service";
import { listCards } from "@/features/knowledge-cards/knowledge-card-service";
import { listPapers } from "@/features/papers/paper-service";
import { normalizeSearchText, doiFromText } from "@/lib/papers/paper-search-index";
import { hasPaperSearchIndex, readPaperSearchIndex, type StoredPaperSearchIndex } from "@/lib/storage/paper-files";
import { richTextPlainText } from "@/lib/rich-text";
import type { Paper } from "@/types/paper";

export type SearchHitKind = "metadata" | "pdf" | "highlight" | "card" | "notes" | "ai";

export type SearchHit = {
  id: string;
  kind: SearchHitKind;
  label: string;
  title: string;
  snippet: string;
  href: string;
  page?: number;
  score: number;
};

export type PaperSearchGroup = {
  paper: Paper;
  hits: SearchHit[];
  score: number;
};

export type UnifiedSearchResult = {
  groups: PaperSearchGroup[];
  totalHits: number;
  indexedPapers: number;
  missingIndexPaperIds: string[];
};

type CachedIndex = { value: StoredPaperSearchIndex | null; loadedAt: number };
const indexCache = new Map<string, CachedIndex>();
const INDEX_CACHE_MS = 5 * 60_000;

export async function loadPaperIndex(paperId: string, fresh = false): Promise<StoredPaperSearchIndex | null> {
  const cached = indexCache.get(paperId);
  if (!fresh && cached && Date.now() - cached.loadedAt < INDEX_CACHE_MS) return cached.value;
  let value: StoredPaperSearchIndex | null = null;
  try {
    value = await readPaperSearchIndex(paperId);
  } catch (error) {
    console.error("论文全文索引读取失败", { paperId, error });
  }
  indexCache.set(paperId, { value, loadedAt: Date.now() });
  return value;
}

export function invalidatePaperIndex(paperId: string): void {
  indexCache.delete(paperId);
}

function terms(query: string): string[] {
  return normalizeSearchText(query).split(/\s+/).filter(Boolean).slice(0, 10);
}

function matchScore(value: string, queryTerms: string[], boost = 1): number {
  const normalized = normalizeSearchText(value);
  if (!normalized || queryTerms.some((term) => !normalized.includes(term))) return 0;
  const phrase = queryTerms.join(" ");
  return (queryTerms.reduce((score, term) => score + normalized.split(term).length - 1, 0) +
    (normalized.includes(phrase) ? 4 : 0)) * boost;
}

function snippet(value: string, queryTerms: string[], maxLength = 220): string {
  const plain = value.replace(/\s+/g, " ").trim();
  if (plain.length <= maxLength) return plain;
  const normalized = normalizeSearchText(plain);
  const positions = queryTerms.map((term) => normalized.indexOf(term)).filter((position) => position >= 0);
  const center = positions.length ? Math.min(...positions) : 0;
  const start = Math.max(0, center - Math.floor(maxLength * 0.35));
  const end = Math.min(plain.length, start + maxLength);
  return `${start > 0 ? "…" : ""}${plain.slice(start, end).trim()}${end < plain.length ? "…" : ""}`;
}

export async function unifiedSearch(query: string): Promise<UnifiedSearchResult> {
  const queryTerms = terms(query);
  const papers = await listPapers();
  if (queryTerms.length === 0) {
    const indexAvailability = await Promise.all(papers.map(async (paper) => {
      if (!paper.pdf_source) return false;
      try { return await hasPaperSearchIndex(paper.id); } catch { return false; }
    }));
    return {
      groups: [],
      totalHits: 0,
      indexedPapers: indexAvailability.filter(Boolean).length,
      missingIndexPaperIds: papers.filter((paper, index) => paper.pdf_source && !indexAvailability[index]).map((paper) => paper.id),
    };
  }
  const [highlights, cards, indexes] = await Promise.all([
    listAllHighlights(),
    listCards(),
    Promise.all(papers.map((paper) => paper.pdf_source ? loadPaperIndex(paper.id) : null)),
  ]);
  const indexAvailability = indexes.map(Boolean);
  const missingIndexPaperIds = papers.filter((paper, index) => paper.pdf_source && !indexAvailability[index]).map((paper) => paper.id);

  const highlightsByPaper = Map.groupBy(highlights, (highlight) => highlight.paper_id);
  const cardsByPaper = Map.groupBy(cards.filter((card) => card.paper_id), (card) => card.paper_id!);
  const groups: PaperSearchGroup[] = [];

  papers.forEach((paper, paperIndex) => {
    const hits: SearchHit[] = [];
    const metadata = [paper.title, paper.chinese_title, paper.publication_source, paper.keywords.join(" "), paper.paper_types.join(" ")].filter(Boolean).join(" · ");
    const metadataScore = matchScore(metadata, queryTerms, 4);
    if (metadataScore) hits.push({ id: `metadata-${paper.id}`, kind: "metadata", label: "论文信息", title: paper.chinese_title || paper.title, snippet: metadata, href: `/papers/${paper.id}`, score: metadataScore });

    if (paper.my_notes) {
      const plainNotes = richTextPlainText(paper.my_notes);
      const score = matchScore(plainNotes, queryTerms, 2.5);
      if (score) hits.push({ id: `notes-${paper.id}`, kind: "notes", label: "我的笔记", title: "My Notes", snippet: snippet(plainNotes, queryTerms), href: `/papers/${paper.id}`, score });
    }

    const aiText = Object.entries(paper.ai_values)
      .filter(([key]) => !key.startsWith("__"))
      .map(([, value]) => Array.isArray(value) ? value.join(" ") : value)
      .join("\n");
    const aiScore = matchScore(aiText, queryTerms, 2);
    if (aiScore) hits.push({ id: `ai-${paper.id}`, kind: "ai", label: "AI 字段", title: "核心内容", snippet: snippet(aiText, queryTerms), href: `/papers/${paper.id}`, score: aiScore });

    for (const highlight of highlightsByPaper.get(paper.id) ?? []) {
      const value = `${highlight.text} ${highlight.note ?? ""}`;
      const score = matchScore(value, queryTerms, 3);
      if (score) hits.push({ id: `highlight-${highlight.id}`, kind: "highlight", label: "高亮", title: `第 ${highlight.page} 页高亮`, snippet: snippet(value, queryTerms), href: `/papers/${paper.id}/read?page=${highlight.page}&highlight=${highlight.id}`, page: highlight.page, score });
    }

    for (const card of cardsByPaper.get(paper.id) ?? []) {
      const value = `${card.title} ${richTextPlainText(card.content)} ${card.source_text ?? ""} ${card.tags.join(" ")}`;
      const score = matchScore(value, queryTerms, 2.5);
      if (score) hits.push({ id: `card-${card.id}`, kind: "card", label: "知识卡片", title: card.title, snippet: snippet(value, queryTerms), href: `/cards/${card.id}`, page: card.source_page ?? undefined, score });
    }

    const pageHits = (indexes[paperIndex]?.pages ?? []).flatMap((page) => {
      const score = matchScore(page.text, queryTerms, 1.5);
      return score ? [{ id: `pdf-${paper.id}-${page.page}`, kind: "pdf" as const, label: "PDF 正文", title: `第 ${page.page} 页`, snippet: snippet(page.text, queryTerms), href: `/papers/${paper.id}/read?page=${page.page}`, page: page.page, score }] : [];
    }).sort((a, b) => b.score - a.score).slice(0, 5);
    hits.push(...pageHits);

    hits.sort((a, b) => b.score - a.score);
    if (hits.length) groups.push({ paper, hits, score: hits.reduce((sum, hit) => sum + hit.score, 0) });
  });

  groups.sort((a, b) => b.score - a.score);
  return { groups, totalHits: groups.reduce((sum, group) => sum + group.hits.length, 0), indexedPapers: indexAvailability.filter(Boolean).length, missingIndexPaperIds };
}

function titleSimilarity(left: string, right: string): number {
  const stop = new Set(["the", "and", "for", "with", "from", "into", "using", "via", "of", "a", "an"]);
  const words = (value: string) => new Set(normalizeSearchText(value).match(/[\p{L}\p{N}]+/gu)?.filter((word) => word.length > 2 && !stop.has(word)) ?? []);
  const a = words(left);
  const b = words(right);
  if (!a.size || !b.size) return 0;
  return [...a].filter((word) => b.has(word)).length / Math.min(a.size, b.size);
}

export type CitationGraph = {
  nodes: { id: string; title: string; chineseTitle: string | null; keywords: string[]; indexed: boolean }[];
  edges: { source: string; target: string; reason: "doi" | "title" }[];
  externalReferences: Record<string, { raw: string; doi: string | null; title: string | null }[]>;
};

export async function buildCitationGraph(): Promise<CitationGraph> {
  const papers = await listPapers();
  const indexes = await Promise.all(papers.map((paper) => paper.pdf_source ? loadPaperIndex(paper.id) : null));
  const paperDois = new Map(papers.map((paper) => [paper.id, doiFromText(`${paper.website_url ?? ""} ${paper.pdf_source ?? ""}`)]));
  const edges: CitationGraph["edges"] = [];
  const externalReferences: CitationGraph["externalReferences"] = {};
  const edgeKeys = new Set<string>();

  papers.forEach((source, sourceIndex) => {
    const unmatched: StoredPaperSearchIndex["references"] = [];
    for (const reference of indexes[sourceIndex]?.references ?? []) {
      const target = papers.find((candidate) => {
        if (candidate.id === source.id) return false;
        const candidateDoi = paperDois.get(candidate.id);
        if (reference.doi && candidateDoi && reference.doi === candidateDoi) return true;
        const referenceTitle = reference.title || reference.raw;
        return titleSimilarity(candidate.title, referenceTitle) >= 0.72;
      });
      if (!target) {
        unmatched.push(reference);
        continue;
      }
      const key = `${source.id}:${target.id}`;
      if (!edgeKeys.has(key)) {
        edgeKeys.add(key);
        edges.push({ source: source.id, target: target.id, reason: reference.doi && paperDois.get(target.id) === reference.doi ? "doi" : "title" });
      }
    }
    externalReferences[source.id] = unmatched.slice(0, 20);
  });

  return {
    nodes: papers.map((paper, index) => ({ id: paper.id, title: paper.title, chineseTitle: paper.chinese_title, keywords: paper.keywords, indexed: Boolean(indexes[index]) })),
    edges,
    externalReferences,
  };
}
