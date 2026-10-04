import { generateText, type ChatMessage } from "@/lib/ai/client";
import { AI_SYSTEM_PROMPT, buildChineseTitlePrompt, buildMetadataExtractionPrompt } from "@/lib/ai/prompts";
import {
  parsePdfBuffer,
  type PdfMetadata,
} from "@/lib/pdf/parser";
import { fetchPaperFile } from "@/lib/storage/paper-files";
import { conferenceFromText, normalizePublicationSource } from "@/lib/papers/publication-source";

const IMPORT_SCAN_PAGES = 8;
const AI_METADATA_MAX_ATTEMPTS = 4;

export type ParsedPaperFields = {
  title: string;
  chinese_title: string | null;
  website_url: string | null;
  pdf_source: string | null;
  publication_source: string | null;
  published_at: string | null;
  keywords: string[];
  paper_types: string[];
  raw_text: string;
  pdf_buffer: ArrayBuffer | null;
  warning?: string;
};

function websiteFromText(text: string): string | null {
  const match = text.match(/https?:\/\/(?:dx\.)?doi\.org\/(10\.\d{4,9}\/[^\s<>"']+)/i);
  return match ? `https://doi.org/${match[1].replace(/[.,;:)]+$/, "")}` : null;
}

function publicationFromText(text: string): string | null {
  const conference = conferenceFromText(text);
  if (conference) return conference;
  const match = text.match(
    /\b(IASDR|ServDes|CHI|DIS|CSCW|UIST|IUI|FAccT|NeurIPS|ICML|ICLR|ACL|EMNLP|CVPR|ICCV|ECCV|SIGGRAPH)\s+(20\d{2})\b/i,
  );
  if (match) return `${match[1].toLowerCase() === "servdes" ? "ServDes" : match[1].toUpperCase()} ${match[2]}`;
  if (/\bIASDR Conference Series\b/i.test(text)) {
    const year = text.slice(0, 2000).match(/\b20\d{2}\b/)?.[0];
    return year ? `IASDR ${year}` : "IASDR";
  }
  if (/\bServDes Conference Series\b/i.test(text)) {
    const year = text.slice(0, 2000).match(/\b20\d{2}\b/)?.[0];
    return year ? `ServDes ${year}` : "ServDes";
  }
  const arxiv = text.match(/\barXiv\s*:\s*\d{4}\.\d{4,5}\b/i);
  if (arxiv) return "arXiv";
  const journal = text.match(/(?:published in|journal of|proceedings of)\s+([^\n.]{8,90})/i);
  return journal ? journal[0].trim() : null;
}

function cleanPdfTitle(meta: PdfMetadata): string {
  const valid = (value: string | undefined) => {
    const candidate = (value || "").replace(/\s+/g, " ").trim();
    return /^(untitled|document|microsoft word|paper|viewcontent|\S+\.pdf)$/i.test(candidate) ? "" : candidate;
  };
  const visible = valid(meta.pageTitle);
  const embedded = valid(meta.title);
  if (visible && embedded) {
    const words = (value: string) => new Set(value.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
    const embeddedWords = words(embedded);
    const visibleWords = words(visible);
    const overlap = [...embeddedWords].filter((word) => visibleWords.has(word)).length / Math.max(embeddedWords.size, 1);
    if (overlap > 0.7) return embedded;
  }
  return visible || embedded;
}

function chineseTitleFromText(text: string): string | null {
  const lines = text.split("\n").slice(0, 35);
  const line = lines.find((value) => {
    const han = (value.match(/[\u3400-\u9fff]/g) ?? []).length;
    return han >= 6 && han / Math.max(value.length, 1) > 0.45 && value.length <= 100;
  });
  return line?.trim() ?? null;
}

function publicationDateFromText(text: string): string | null {
  const frontMatter = text.slice(0, 4000);
  const dated = frontMatter.match(/\b(?:published|publication date|online|date)\s*[:：]?\s*(20\d{2})[-/.](0?[1-9]|1[0-2])(?:[-/.](0?[1-9]|[12]\d|3[01]))?\b/i);
  if (dated) return `${dated[1]}-${dated[2].padStart(2, "0")}${dated[3] ? `-${dated[3].padStart(2, "0")}` : ""}`;
  return null;
}

function knownProceedingsMonth(source: string | null): string | null {
  // These proceedings' publication months were checked against their publisher records.
  if (source === "IASDR 2025") return "2025-12";
  if (source === "ServDes 2025") return "2025-10";
  if (source === "CHI 2025") return "2025-04";
  return null;
}

function paperTypesFromText(text: string): string[] {
  const intro = text.slice(0, 4500).toLowerCase();
  const types: string[] = [];
  if (/systematic literature review|scoping review|literature review|survey of (?:the )?literature|meta-analysis/.test(intro)) types.push("文献综述");
  if (/user study|interviews?|diary study|ethnograph|participants|survey respondents|user research/.test(intro)) types.push("用户洞察");
  if (/framework|methodology|methodological|toolkit|design method|workflow/.test(intro)) types.push("工具方法论");
  if (/case study|prototype|design practice|design process/.test(intro)) types.push("设计实践");
  return types;
}

function fillPdfFields(fields: ParsedPaperFields, text: string, meta: PdfMetadata): void {
  fields.title = cleanPdfTitle(meta) || fields.title;
  fields.chinese_title ||= chineseTitleFromText(text);
  fields.keywords = fields.keywords.length ? fields.keywords : meta.keywords ?? [];
  fields.website_url ||= websiteFromText(text.slice(0, 5000));
  fields.publication_source ||= publicationFromText(text.slice(0, 6000));
  fields.published_at ||= publicationDateFromText(text) || knownProceedingsMonth(fields.publication_source);
  fields.paper_types = fields.paper_types.length ? fields.paper_types : paperTypesFromText(text);
  fields.raw_text = text;
}

function validWebsite(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function decodeHtml(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function getTitleFromHtml(html: string): string | null {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match ? decodeHtml(match[1].trim()) : null;
}

function getMetaContent(html: string, keys: string[]): string | null {
  const tags = html.match(/<meta[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const keyMatch = tag.match(/(?:name|property)=["']([^"']+)["']/i);
    const key = keyMatch ? keyMatch[1].toLowerCase() : null;
    if (key && keys.includes(key)) {
      const contentMatch = tag.match(/content=["']([^"']*)["']/i);
      if (contentMatch) return decodeHtml(contentMatch[1].trim());
    }
  }
  return null;
}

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

function missingRequiredMetadata(fields: ParsedPaperFields): string[] {
  return [
    !fields.title && "原文标题",
    !fields.chinese_title && "中文简要标题",
    !fields.publication_source && "来源",
    !/^\d{4}-\d{2}/.test(fields.published_at ?? "") && "发布时间（年-月）",
    fields.paper_types.length === 0 && "类型",
  ].filter((value): value is string => Boolean(value));
}

function mergeAiMetadata(
  fallback: ParsedPaperFields,
  obj: Record<string, unknown>,
): ParsedPaperFields {
  return {
    ...fallback,
    title: fallback.title || (typeof obj.title === "string" ? obj.title.trim() : ""),
    chinese_title:
      typeof obj.chinese_title === "string" && obj.chinese_title.trim()
        ? obj.chinese_title.trim()
        : fallback.chinese_title,
    website_url: validWebsite(obj.website_url) ?? fallback.website_url,
    publication_source:
      !fallback.publication_source && typeof obj.publication_source === "string" && obj.publication_source
        ? normalizePublicationSource(obj.publication_source)
        : fallback.publication_source,
    published_at:
      !/^\d{4}-\d{2}/.test(fallback.published_at ?? "") && typeof obj.published_at === "string" && obj.published_at
        ? obj.published_at.trim()
        : fallback.published_at,
    keywords: !fallback.keywords.length && Array.isArray(obj.keywords)
      ? obj.keywords.map(String).map((value) => value.trim()).filter(Boolean)
      : fallback.keywords,
    paper_types: !fallback.paper_types.length && Array.isArray(obj.paper_types)
      ? obj.paper_types.map(String).filter((value) => ["设计实践", "用户洞察", "工具方法论", "文献综述"].includes(value))
      : fallback.paper_types,
  };
}

async function tryAiMetadata(
  context: string,
  fallback: ParsedPaperFields,
): Promise<ParsedPaperFields> {
  let result = fallback;
  let lastWarning: string | undefined;
  try {
    for (let attempt = 0; attempt < AI_METADATA_MAX_ATTEMPTS; attempt += 1) {
      const missing = missingRequiredMetadata(result);
      if (missing.length === 0) return { ...result, warning: undefined };
      const messages: ChatMessage[] = [
        { role: "system", content: AI_SYSTEM_PROMPT },
        { role: "user", content: buildMetadataExtractionPrompt(context, missing) },
      ];
      const raw = await generateText(messages, {
        temperature: 0.1,
        maxTokens: 1200,
        thinking: "disabled",
      });
      const obj = parseJsonObject(raw);
      if (!obj) {
        lastWarning = "AI 返回的元数据格式无法识别";
        continue;
      }
      result = mergeAiMetadata(result, obj);
    }
    const missing = missingRequiredMetadata(result);
    return {
      ...result,
      warning: lastWarning ?? `AI 多轮识别后仍缺少：${missing.join("、")}`,
    };
  } catch (error) {
    console.error("论文元数据 AI 提取失败", error);
    return { ...result, warning: "AI 自动识别失败" };
  }
}

function shouldUseAi(fields: ParsedPaperFields, useAi: boolean): boolean {
  return useAi && Boolean(fields.title || fields.raw_text) && missingRequiredMetadata(fields).length > 0;
}

export async function completeParsedMetadataWithAi(fields: ParsedPaperFields): Promise<ParsedPaperFields> {
  if (!shouldUseAi(fields, true)) return fields;
  const context = [
    `标题：${fields.title}`,
    `正文节选：${fields.raw_text.slice(0, 6000)}`,
    `官网链接：${fields.website_url ?? ""}`,
    `来源：${fields.publication_source ?? ""}`,
  ].join("\n");
  return tryAiMetadata(context, fields);
}

export async function parseFromUrl(
  url: string,
  useAi = false,
): Promise<ParsedPaperFields> {
  const fallback: ParsedPaperFields = {
    title: "",
    chinese_title: null,
    website_url: url,
    pdf_source: null,
    publication_source: null,
    published_at: null,
    keywords: [],
    paper_types: [],
    raw_text: "",
    pdf_buffer: null,
  };

  // 1. 抓取 URL，判断是否为 PDF 直链
  let response: Response | null = null;
  try {
    response = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      redirect: "follow",
    });
  } catch {
    response = null;
  }

  const contentType = (response?.headers.get("content-type") ?? "").toLowerCase();
  const looksLikePdf = /\.pdf($|[?#])/i.test(url);

  // 2. PDF 直链：直接解析 PDF 全文
  if (response && (contentType.includes("application/pdf") || looksLikePdf)) {
    try {
      const buffer = await response.arrayBuffer();
      const { text, meta } = await parsePdfBuffer(buffer, IMPORT_SCAN_PAGES);
      fillPdfFields(fallback, text, meta);
      fallback.website_url ||= url;
      fallback.pdf_source = url;
      fallback.pdf_buffer = buffer;

      const context = [
        `标题：${fallback.title}`,
        `正文节选：${text.slice(0, 6000)}`,
        `URL：${url}`,
      ].join("\n");
      return shouldUseAi(fallback, useAi) ? tryAiMetadata(context, fallback) : fallback;
    } catch {
      // PDF 解析失败时回退到 HTML 提取
    }
  }

  // 3. HTML 页面：提取 meta 信息
  let html = "";
  try {
    if (
      response &&
      response.ok &&
      (contentType.includes("text/html") || contentType.includes("text/plain"))
    ) {
      html = await response.text();
    }
  } catch {
    // 忽略
  }

  const title =
    getMetaContent(html, ["citation_title", "og:title"]) ??
    getTitleFromHtml(html) ??
    "";
  const publicationSource = getMetaContent(html, [
    "citation_journal_title",
    "citation_conference_title",
    "citation_book_title",
    "og:site_name",
  ]);
  const publishedAt = getMetaContent(html, [
    "citation_publication_date",
    "citation_date",
    "article:published_time",
  ]);
  const keywordsRaw = getMetaContent(html, ["citation_keywords", "keywords"]);
  const keywords = keywordsRaw
    ? keywordsRaw.split(/[,;，；]/).map((k) => k.trim()).filter(Boolean)
    : [];
  const description =
    getMetaContent(html, ["citation_abstract", "description", "og:description"]) ?? "";

  fallback.title = title;
  fallback.publication_source = normalizePublicationSource(publicationSource);
  fallback.published_at = publishedAt;
  fallback.keywords = keywords;

  // 4. 尝试下载论文 PDF 全文（arxiv 等通过 citation_pdf_url 提供）
  let pdfText = "";
  const pdfUrl = getMetaContent(html, ["citation_pdf_url"]);
  if (pdfUrl) {
    try {
      const pdfResponse = await fetch(pdfUrl, {
        headers: { "User-Agent": "Mozilla/5.0" },
        redirect: "follow",
      });
      if (pdfResponse.ok) {
        const buffer = await pdfResponse.arrayBuffer();
        const { text, meta } = await parsePdfBuffer(buffer, IMPORT_SCAN_PAGES);
        pdfText = text;
        fallback.pdf_source = pdfUrl;
        fallback.pdf_buffer = buffer;
        fillPdfFields(fallback, text, meta);
      }
    } catch {
      // 下载 PDF 失败时仅保留页面摘要
    }
  }

  fallback.raw_text = pdfText || description;

  const context = [
    `标题：${title}`,
    `描述/摘要：${description.slice(0, 2000)}`,
    `正文节选：${pdfText.slice(0, 6000)}`,
    `关键词：${keywords.join("、")}`,
    `URL：${url}`,
  ].join("\n");

  return shouldUseAi(fallback, useAi) ? tryAiMetadata(context, fallback) : fallback;
}

export async function parseFromPdf(
  pdfSource: string,
  pdfBuffer?: ArrayBuffer,
  useAi = false,
  expectedPaperId?: string,
): Promise<ParsedPaperFields> {
  const fallback: ParsedPaperFields = {
    title: "",
    chinese_title: null,
    website_url: null,
    pdf_source: pdfSource,
    publication_source: null,
    published_at: null,
    keywords: [],
    paper_types: [],
    raw_text: "",
    pdf_buffer: null,
  };

  let text = "";
  try {
    const buffer = pdfBuffer ?? await (async () => {
      const response = await fetchPaperFile(pdfSource, undefined, expectedPaperId);
      if (!response.ok) throw new Error(`PDF 下载失败 (${response.status})`);
      return response.arrayBuffer();
    })();
    const parsed = await parsePdfBuffer(buffer, IMPORT_SCAN_PAGES);
    text = parsed.text;
    fillPdfFields(fallback, text, parsed.meta);
  } catch (error) {
    console.error("PDF 元数据解析失败", error);
    fallback.warning = "PDF 文本解析失败";
  }

  fallback.raw_text = text;

  const context = [
    `标题：${fallback.title}`,
    `正文节选：${text.slice(0, 6000)}`,
    `官网链接：${fallback.website_url ?? ""}`,
    `来源：${fallback.publication_source ?? ""}`,
  ].join("\n");

  return shouldUseAi(fallback, useAi) ? tryAiMetadata(context, fallback) : fallback;
}

export async function generateChineseTitle(title: string): Promise<string> {
  const messages: ChatMessage[] = [
    { role: "system", content: AI_SYSTEM_PROMPT },
    { role: "user", content: buildChineseTitlePrompt(title) },
  ];
  const raw = await generateText(messages, { temperature: 0.1, maxTokens: 120, thinking: "disabled" });
  return raw.trim();
}
