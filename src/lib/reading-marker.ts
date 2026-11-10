export const READING_MARKER_MIME = "application/x-paperly-reading-marker";

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function snappedPageOffset(page: HTMLElement, clientY: number): number {
  const pageBounds = page.getBoundingClientRect();
  const spans = Array.from(page.querySelectorAll<HTMLElement>(".pdf-text-layer span"));
  const rows: Array<{ top: number; bottom: number }> = [];

  for (const span of spans) {
    const bounds = span.getBoundingClientRect();
    if (bounds.height < 2 || bounds.bottom < pageBounds.top || bounds.top > pageBounds.bottom) continue;
    const existing = rows.find((row) => Math.abs(row.top - bounds.top) <= 3);
    if (existing) existing.bottom = Math.max(existing.bottom, bounds.bottom);
    else rows.push({ top: bounds.top, bottom: bounds.bottom });
  }

  rows.sort((left, right) => left.top - right.top);
  const candidates = rows.length > 0
    ? [
        Math.max(pageBounds.top, rows[0].top - 4),
        ...rows.slice(0, -1).map((row, index) => (row.bottom + rows[index + 1].top) / 2),
        Math.min(pageBounds.bottom, rows[rows.length - 1].bottom + 4),
      ]
    : Array.from({ length: 61 }, (_, index) => pageBounds.top + pageBounds.height * index / 60);
  const snappedY = candidates.reduce((closest, candidate) =>
    Math.abs(candidate - clientY) < Math.abs(closest - clientY) ? candidate : closest,
  candidates[0] ?? clientY);
  return clamp01((snappedY - pageBounds.top) / Math.max(1, pageBounds.height));
}

export function readingMarkerFromPoint(root: HTMLElement, clientY: number): { page: number; offset: number } | null {
  const pages = Array.from(root.querySelectorAll<HTMLElement>("[data-pdf-page]"));
  const target = pages.find((element) => {
    const bounds = element.getBoundingClientRect();
    return clientY >= bounds.top && clientY <= bounds.bottom;
  }) ?? pages.reduce<HTMLElement | null>((closest, element) => {
    if (!closest) return element;
    return Math.abs(element.getBoundingClientRect().top - clientY) < Math.abs(closest.getBoundingClientRect().top - clientY)
      ? element
      : closest;
  }, null);
  if (!target) return null;
  return { page: Number(target.dataset.pdfPage), offset: snappedPageOffset(target, clientY) };
}
