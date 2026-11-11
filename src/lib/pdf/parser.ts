import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { fetchPaperFile } from "@/lib/storage/paper-files";
import { withPdfWork } from "./work-limit";

export type PdfMetadata = {
  title?: string;
  author?: string;
  keywords?: string[];
  pageTitle?: string;
};

async function fetchPdfBuffer(source: string, expectedPaperId?: string): Promise<ArrayBuffer> {
  const response = await fetchPaperFile(source, undefined, expectedPaperId);
  if (!response.ok) {
    throw new Error(`PDF 下载失败 (${response.status})`);
  }
  return response.arrayBuffer();
}

export type ParsedPdfContent = {
  text: string;
  meta: PdfMetadata;
  pages: string[];
};

function dedupeRepeatedLine(value: string): string {
  const words = value.split(/\s+/);
  if (words.length >= 6 && words.length % 2 === 0) {
    const half = words.length / 2;
    if (words.slice(0, half).join(" ") === words.slice(half).join(" ")) {
      return words.slice(0, half).join(" ");
    }
  }
  return value;
}

/**
 * 从 PDF 二进制内容一次性解析出全文文本与内嵌元数据。
 * 只用一次 getDocument，避免并发对同一 buffer 的 transfer 冲突。
 */
export async function parsePdfBuffer(
  buffer: ArrayBuffer,
  maxPages?: number,
): Promise<ParsedPdfContent> {
  return withPdfWork("text-extraction", () => parsePdfBufferExclusive(buffer, maxPages));
}

async function parsePdfBufferExclusive(buffer: ArrayBuffer, maxPages?: number): Promise<ParsedPdfContent> {
  // 复制一份再交给 pdfjs，避免 worker 通过 transfer detach 调用方持有的 buffer，
  // 否则 parseFromUrl 保存的 pdf_buffer 会变成空 buffer，导致上传空 PDF。
  const loading = getDocument({ data: new Uint8Array(buffer.slice(0)), disableFontFace: true, maxImageSize: 4_000_000 });
  try {
    const doc = await loading.promise;
    const metadata = await doc.getMetadata();
    const info = (metadata.info ?? {}) as {
      Title?: string;
      Author?: string;
      Keywords?: string;
    };

    const pages: string[] = [];
    let pageTitle: string | undefined;
    const pageCount = Math.min(doc.numPages, maxPages ?? doc.numPages);
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();
      const lines: { text: string; size: number }[] = [];
      let line = "";
      let lineSize = 0;
      let previousRight: number | null = null;
      for (const item of content.items) {
        if (!("str" in item)) continue;
        const size = Math.abs(item.transform[3]) || item.height || 0;
        const gap = previousRight === null ? 0 : item.transform[4] - previousRight;
        if (line && !/\s$/.test(line) && !/^\s/.test(item.str) && gap > Math.max(size * 0.12, 1)) line += " ";
        line += item.str;
        lineSize = Math.max(lineSize, size);
        previousRight = item.transform[4] + item.width;
        if (item.hasEOL) {
          lines.push({ text: dedupeRepeatedLine(line.trim().replace(/\s+/g, " ")), size: lineSize });
          line = "";
          lineSize = 0;
          previousRight = null;
        }
      }
      if (line.trim()) lines.push({ text: dedupeRepeatedLine(line.trim().replace(/\s+/g, " ")), size: lineSize });
      const text = lines.map(({ text: value }) => value).join("\n");
      if (pageNumber === 1) {
        const candidates = lines.filter(({ text: value }) =>
          value.length >= 12 && value.length <= 220 &&
          !/^(abstract|keywords?|introduction|doi|https?:|arxiv|proceedings|copyright|\d+\s*$)/i.test(value) &&
          !/design research society|drs digital library|conference series|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+\d/i.test(value) &&
          !/@|©|\b(?:university|conference|journal|proceedings)\b/i.test(value)
        );
        const maxSize = Math.max(...candidates.map(({ size }) => size), 0);
        const best = candidates.find(({ size }) => size >= maxSize * 0.92);
        if (best) {
          const index = lines.indexOf(best);
          pageTitle = [best.text, ...lines.slice(index + 1, index + 3)
            .filter(({ text: value, size }) => size >= maxSize * 0.85 && value.length > 8)
            .map(({ text: value }) => value)].join(" ").trim();
        }
      }
      pages.push(text);
      page.cleanup();
    }

    return {
      text: pages.join("\n\n"),
      pages,
      meta: {
        title: info.Title,
        pageTitle,
        author: info.Author,
        keywords: info.Keywords
          ? info.Keywords.split(/[,;，；]/).map((k) => k.trim()).filter(Boolean)
          : undefined,
      },
    };
  } finally {
    await loading.destroy();
  }
}

/**
 * 从 PDF 二进制内容提取全文文本。
 */
export async function extractPdfTextFromBuffer(buffer: ArrayBuffer): Promise<string> {
  const { text } = await parsePdfBuffer(buffer);
  return text;
}

/**
 * 从 PDF 二进制内容提取内嵌元数据（标题 / 作者 / 关键词）。
 */
export async function extractPdfMetadataFromBuffer(
  buffer: ArrayBuffer,
): Promise<PdfMetadata> {
  const { meta } = await parsePdfBuffer(buffer);
  return meta;
}

/**
 * 从 PDF 源（远程 URL 或 Storage 公开 URL）提取全文文本。
 * 用于 AI 分析与元数据解析，失败时由调用方降级处理。
 */
export async function extractPdfText(source: string, expectedPaperId?: string): Promise<string> {
  const buffer = await fetchPdfBuffer(source, expectedPaperId);
  return extractPdfTextFromBuffer(buffer);
}

/**
 * 提取 PDF 内嵌元数据（标题 / 作者 / 关键词）。
 */
export async function extractPdfMetadata(source: string): Promise<PdfMetadata> {
  const buffer = await fetchPdfBuffer(source);
  return extractPdfMetadataFromBuffer(buffer);
}
