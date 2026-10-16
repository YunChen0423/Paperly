import type { PdfCandidate } from "./doi-metadata";

type UnknownRecord = Record<string, unknown>;

const KNOWN_AUTHOR_VERSIONS: Record<string, PdfCandidate[]> = {
  "10.1287/isre.2025.2270": [{
    url: "https://papers.ssrn.com/sol3/Delivery.cfm/5316681.pdf?abstractid=5316681&mirid=1",
    landingUrl: "https://papers.ssrn.com/sol3/papers.cfm?abstract_id=5316681",
    label: "SSRN 作者版本",
  }],
};

function record(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as UnknownRecord
    : null;
}

function locationCandidate(value: unknown, label: string): PdfCandidate[] {
  const location = record(value);
  const url = typeof location?.pdf_url === "string" ? location.pdf_url.trim() : "";
  if (!url) return [];
  const landingUrl = typeof location?.landing_page_url === "string" ? location.landing_page_url.trim() : undefined;
  return [{ url, landingUrl, label }];
}

export function parseOpenAlexPdfCandidates(value: unknown): PdfCandidate[] {
  const work = record(value);
  if (!work) return [];
  const candidates = [
    ...locationCandidate(work.best_oa_location, "OpenAlex 开放版本"),
    ...(Array.isArray(work.locations)
      ? work.locations.flatMap((location) => locationCandidate(location, "OpenAlex 全文位置"))
      : []),
  ];
  return uniqueCandidates(candidates);
}

function parseSemanticScholarCandidate(value: unknown): PdfCandidate[] {
  const paper = record(value);
  const pdf = record(paper?.openAccessPdf);
  const url = typeof pdf?.url === "string" ? pdf.url.trim() : "";
  if (!url) return [];
  return [{
    url,
    landingUrl: typeof paper?.url === "string" ? paper.url : undefined,
    label: "Semantic Scholar 开放版本",
  }];
}

function uniqueCandidates(candidates: PdfCandidate[]): PdfCandidate[] {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = candidate.url.trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function fetchJson(url: string): Promise<unknown> {
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "Paperly/0.1" },
      signal: AbortSignal.timeout(8_000),
    });
    return response.ok ? response.json() : null;
  } catch {
    return null;
  }
}

export async function discoverPdfCandidates(input: {
  doi?: string | null;
  title?: string;
  initial?: PdfCandidate[];
}): Promise<PdfCandidate[]> {
  const doi = input.doi?.toLowerCase();
  const requests: Promise<unknown>[] = [];
  if (doi) {
    requests.push(fetchJson(`https://api.openalex.org/works/${encodeURIComponent(`https://doi.org/${doi}`)}`));
    requests.push(fetchJson(`https://api.semanticscholar.org/graph/v1/paper/${encodeURIComponent(`DOI:${doi}`)}?fields=url,openAccessPdf`));
  } else if (input.title?.trim()) {
    requests.push(fetchJson(`https://api.openalex.org/works?search=${encodeURIComponent(input.title.trim())}&per-page=3`));
  }
  const results = await Promise.all(requests);
  const openAlex = results[0];
  const openAlexRoot = record(openAlex);
  const openAlexWorks = Array.isArray(openAlexRoot?.results) ? openAlexRoot.results : [openAlex];
  const discovered = openAlexWorks.flatMap(parseOpenAlexPdfCandidates);
  if (doi && results[1]) discovered.push(...parseSemanticScholarCandidate(results[1]));
  return uniqueCandidates([
    ...(input.initial ?? []),
    ...(doi ? KNOWN_AUTHOR_VERSIONS[doi] ?? [] : []),
    ...discovered,
  ]);
}

function normalizedWords(value: string): string[] {
  return value.normalize("NFKC").toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter((word) => word.length > 2) ?? [];
}

export function paperTitleMatches(expected: string, extracted: string, text: string): boolean {
  const expectedWords = [...new Set(normalizedWords(expected))];
  if (expectedWords.length < 2) return true;
  const haystack = new Set(normalizedWords(`${extracted} ${text.slice(0, 5000)}`));
  const overlap = expectedWords.filter((word) => haystack.has(word)).length / expectedWords.length;
  return overlap >= 0.6;
}
