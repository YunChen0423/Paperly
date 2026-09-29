import type { PDFDocumentProxy } from "pdfjs-dist";

export type OutlineEntry = { id: string; title: string; page: number; top: number; level: number };
export type OutlineResult = { entries: OutlineEntry[]; source: "bookmarks" | "headings" | "pages" };

export type HeadingLine = { text: string; size: number; bold: boolean; top: number };

export function headingLevel(line: HeadingLine, bodySize: number): number | null {
  const text = line.text.trim();
  if (text.length < 3 || text.length > 140 || /(?:https?:|@|\.{4}|…{2})/.test(text)) return null;
  if (/^(?:abstract|摘要|references|参考文献|acknowledg(?:e)?ments?|appendix(?:\s+[A-Z])?)$/i.test(text)) return 0;
  const numbered = text.match(/^(\d{1,2}(?:\.\d{1,2}){0,3})\.?\s+([A-Za-z\p{Script=Han}].*)$/u);
  if (numbered && (line.bold || line.size > bodySize * 1.06 || /^[A-Z\s:–—-]+$/.test(numbered[2]))) {
    return Math.min(3, numbered[1].split(".").length - 1);
  }
  if (/^(?:第[一二三四五六七八九十\d]+[章节]|[一二三四五六七八九十]+、)/.test(text)) return 0;
  if (line.bold && line.size >= bodySize * 1.12 && text.length < 90 && !/[.!?。；;]$/.test(text)) return 0;
  return null;
}

export async function readPdfOutline(doc: PDFDocumentProxy, signal?: AbortSignal): Promise<OutlineResult> {
  const entries: OutlineEntry[] = [];
  const bookmarks = await doc.getOutline().catch(() => null);
  async function visit(items: NonNullable<typeof bookmarks>, level: number) {
    for (const item of items) {
      signal?.throwIfAborted();
      let dest = item.dest;
      if (typeof dest === "string") dest = await doc.getDestination(dest);
      try {
        if (Array.isArray(dest) && dest[0] != null) {
          const index = typeof dest[0] === "number" ? dest[0] : await doc.getPageIndex(dest[0]);
          if (index >= 0 && index < doc.numPages) {
            const pdfPage = await doc.getPage(index + 1);
            const viewport = pdfPage.getViewport({ scale: 1 });
            const y = dest[1]?.name === "XYZ" ? dest[3] : dest[1]?.name === "FitH" ? dest[2] : null;
            const top = typeof y === "number" ? Math.max(0, Math.min(1, viewport.convertToViewportPoint(0, y)[1] / viewport.height)) : 0;
            entries.push({ id: `bookmark-${entries.length}`, title: item.title, page: index + 1, top, level });
          }
        }
      } catch { /* Broken bookmark destinations should not hide valid children. */ }
      if (item.items.length) await visit(item.items, level + 1);
    }
  }
  if (bookmarks) await visit(bookmarks, 0);
  if (entries.length) return { entries, source: "bookmarks" };

  const candidates: OutlineEntry[] = [];
  for (let page = 1; page <= doc.numPages; page++) {
    signal?.throwIfAborted();
    const pdfPage = await doc.getPage(page);
    const content = await pdfPage.getTextContent();
    const viewport = pdfPage.getViewport({ scale: 1 });
    const lines: HeadingLine[] = [];
    let line: HeadingLine | null = null;
    const sizes = new Map<number, number>();
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const size = Math.round(Math.hypot(item.transform[2], item.transform[3]) * 10) / 10;
      sizes.set(size, (sizes.get(size) ?? 0) + item.str.length);
      const top = viewport.convertToViewportPoint(item.transform[4], item.transform[5])[1] / viewport.height;
      const bold = /bold|black|heavy|demi/i.test(item.fontName + (content.styles[item.fontName]?.fontFamily ?? ""));
      if (line && Math.abs(line.top - top) > 0.008) { lines.push(line); line = null; }
      if (!line) line = { text: item.str, size, bold, top };
      else { line.text += ` ${item.str}`; line.size = Math.max(size, line.size); line.bold ||= bold; }
      if (item.hasEOL) { lines.push(line); line = null; }
    }
    if (line) lines.push(line);
    const bodySize = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
    for (const item of lines) {
      const level = headingLevel(item, bodySize);
      if (level === null || item.top < 0.035 || item.top > 0.96) continue;
      // Exclude the large document title on the first page.
      if (page === 1 && item.size > bodySize * 1.5) continue;
      candidates.push({ id: `heading-${page}-${candidates.length}`, title: item.text.trim(), page, top: item.top, level });
    }
    // Yield between pages so opening the navigator does not freeze the reader.
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  const counts = new Map<string, number>();
  for (const item of candidates) counts.set(item.title, (counts.get(item.title) ?? 0) + 1);
  const headings = candidates.filter(item => (counts.get(item.title) ?? 0) < 3);
  return headings.length ? { entries: headings, source: "headings" } : {
    entries: Array.from({ length: doc.numPages }, (_, i) => ({ id: `page-${i + 1}`, title: `第 ${i + 1} 页`, page: i + 1, top: 0, level: 0 })),
    source: "pages",
  };
}
