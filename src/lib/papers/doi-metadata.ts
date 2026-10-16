export type DoiMetadata = {
  doi: string;
  title: string;
  publicationSource: string | null;
  publishedAt: string | null;
  keywords: string[];
  abstract: string;
  pdfCandidates: PdfCandidate[];
};

export type PdfCandidate = {
  url: string;
  landingUrl?: string;
  label: string;
};

type UnknownRecord = Record<string, unknown>;

function record(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as UnknownRecord
    : null;
}

function firstText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (!Array.isArray(value)) return "";
  return value.find((item): item is string => typeof item === "string" && Boolean(item.trim()))?.trim() ?? "";
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 10)));
}

function plainText(value: unknown): string {
  return typeof value === "string"
    ? decodeEntities(value.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()
    : "";
}

function dateFromParts(value: unknown): string | null {
  const source = record(value);
  const dateParts = source?.["date-parts"];
  const parts = Array.isArray(dateParts) && Array.isArray(dateParts[0]) ? dateParts[0] : null;
  const year = Number(parts?.[0]);
  const month = Number(parts?.[1]);
  const day = Number(parts?.[2]);
  if (!Number.isInteger(year) || year < 1000 || year > 9999) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return String(year);
  const result = `${year}-${String(month).padStart(2, "0")}`;
  return Number.isInteger(day) && day >= 1 && day <= 31 ? `${result}-${String(day).padStart(2, "0")}` : result;
}

function crossrefPdfCandidates(message: UnknownRecord): PdfCandidate[] {
  if (!Array.isArray(message.link)) return [];
  return message.link.flatMap((value) => {
    const link = record(value);
    const url = typeof link?.URL === "string" ? link.URL.trim() : "";
    const contentType = typeof link?.["content-type"] === "string" ? link["content-type"].toLowerCase() : "";
    if (!url || (!contentType.includes("pdf") && !/\.pdf(?:$|[?#])|\/pdf\//i.test(url))) return [];
    return [{ url, label: "Crossref 全文链接" }];
  });
}

export function doiFromUrl(value: string): string | null {
  let decoded = value;
  try { decoded = decodeURIComponent(value); } catch { /* Keep the original URL when percent encoding is malformed. */ }
  const match = decoded.match(/(?:doi\.org\/|\/doi\/(?:abs\/|full\/|pdf\/)?)(10\.\d{4,9}\/[\w.()/:+-]+)/i)
    ?? decoded.match(/\b(10\.\d{4,9}\/[\w.()/:+-]+)\b/i);
  return match?.[1]?.replace(/[.,;:)]+$/, "") ?? null;
}

export function parseCrossrefMetadata(value: unknown, expectedDoi: string): DoiMetadata | null {
  const root = record(value);
  const message = record(root?.message ?? value);
  if (!message) return null;
  const title = plainText(firstText(message.title));
  if (!title) return null;
  const doi = firstText(message.DOI) || expectedDoi;
  const publicationSource = plainText(firstText(message["container-title"])) || null;
  const publishedAt = dateFromParts(message["published-online"])
    ?? dateFromParts(message.published)
    ?? dateFromParts(message.issued)
    ?? dateFromParts(message["published-print"])
    ?? dateFromParts(message.created);
  const keywords = Array.isArray(message.subject)
    ? message.subject.flatMap((item) => typeof item === "string" && item.trim() ? [item.trim()] : [])
    : [];
  return {
    doi,
    title,
    publicationSource,
    publishedAt,
    keywords,
    abstract: plainText(message.abstract),
    pdfCandidates: crossrefPdfCandidates(message),
  };
}

export async function fetchDoiMetadata(doi: string): Promise<DoiMetadata | null> {
  try {
    const response = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, {
      headers: { Accept: "application/json", "User-Agent": "Paperly/0.1" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return null;
    return parseCrossrefMetadata(await response.json(), doi);
  } catch {
    return null;
  }
}
