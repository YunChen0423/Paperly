import { parsePdfBuffer } from "@/lib/pdf/parser";
import {
  uploadPaperSearchIndex,
  type StoredPaperSearchIndex,
} from "@/lib/storage/paper-files";

const DOI_PATTERN = /10\.\d{4,9}\/[-._;()/:A-Z0-9]+/i;

export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function doiFromText(value: string): string | null {
  const match = value.match(DOI_PATTERN)?.[0];
  return match ? match.replace(/[.,;:)}\]]+$/, "").toLocaleLowerCase() : null;
}

function probableReferenceTitle(raw: string): string | null {
  const quoted = raw.match(/[“\"]([^”\"]{12,220})[”\"]/);
  if (quoted) return quoted[1].trim();
  const withoutDoi = raw.replace(/https?:\/\/\S+|doi\s*:\s*\S+/gi, " ");
  const afterYear = withoutDoi.split(/\b(?:19|20)\d{2}[a-z]?\s*[.)]?\s*/i)[1];
  if (!afterYear) return null;
  const candidate = afterYear
    .split(/\.(?:\s+(?:In\b|Proceedings\b|Journal\b|arXiv\b|ACM\b|IEEE\b)|$)/i)[0]
    ?.replace(/^[:.,;\s]+|[:.,;\s]+$/g, "")
    .trim();
  return candidate && candidate.length >= 10 && candidate.length <= 260 ? candidate : null;
}

export function extractReferences(pages: string[]): StoredPaperSearchIndex["references"] {
  let startPage = -1;
  let startOffset = 0;
  for (let index = Math.max(0, Math.floor(pages.length * 0.45)); index < pages.length; index += 1) {
    const match = pages[index].match(/(?:^|\n)\s*(references|bibliography|参考文献)\s*(?:\n|$)/i);
    if (match) {
      startPage = index;
      startOffset = (match.index ?? 0) + match[0].length;
    }
  }
  if (startPage < 0) return [];

  const text = [pages[startPage].slice(startOffset), ...pages.slice(startPage + 1)]
    .join("\n")
    .replace(/\u00ad/g, "")
    .trim();
  if (!text) return [];

  const numbered = text
    .split(/\n\s*(?=(?:\[\d{1,3}\]|\d{1,3}[.)])\s+)/)
    .map((entry) => entry.replace(/^(?:\[\d{1,3}\]|\d{1,3}[.)])\s*/, "").replace(/\s+/g, " ").trim())
    .filter((entry) => entry.length >= 24);

  const entries = numbered.length >= 3 ? numbered : text
    .split(/\n(?=[A-ZÀ-ÖØ-Þ][^\n]{0,100}\b(?:19|20)\d{2}[a-z]?\b)/)
    .map((entry) => entry.replace(/\s+/g, " ").trim())
    .filter((entry) => entry.length >= 24);

  const seen = new Set<string>();
  return entries.slice(0, 300).flatMap((raw) => {
    const key = normalizeSearchText(raw).slice(0, 180);
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return [{ raw: raw.slice(0, 1_500), doi: doiFromText(raw), title: probableReferenceTitle(raw) }];
  });
}

export async function buildPaperSearchIndexFromBuffer(
  paperId: string,
  title: string,
  buffer: ArrayBuffer,
): Promise<StoredPaperSearchIndex> {
  const parsed = await parsePdfBuffer(buffer);
  const index: StoredPaperSearchIndex = {
    version: 1,
    paperId,
    title,
    indexedAt: new Date().toISOString(),
    pages: parsed.pages.map((text, pageIndex) => ({ page: pageIndex + 1, text })),
    references: extractReferences(parsed.pages),
  };
  await uploadPaperSearchIndex(index);
  return index;
}
