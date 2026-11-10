export type PaperReadingProgress = {
  page: number;
  pageOffset: number;
  markerPage?: number;
  markerOffset?: number;
  totalPages: number;
  updatedAt: string;
};

export const READING_PROGRESS_KEY = "__reading_progress";

export function readPaperReadingProgress(aiValues: Record<string, string | string[]>): PaperReadingProgress | null {
  const encoded = aiValues[READING_PROGRESS_KEY];
  if (typeof encoded !== "string") return null;
  try {
    const value = JSON.parse(encoded) as Partial<PaperReadingProgress>;
    if (!Number.isInteger(value.page) || (value.page ?? 0) < 1) return null;
    return {
      page: value.page!,
      pageOffset: Math.max(0, Math.min(1, value.pageOffset ?? 0)),
      markerPage: Number.isInteger(value.markerPage) && (value.markerPage ?? 0) > 0 ? value.markerPage : undefined,
      markerOffset: Number.isInteger(value.markerPage) && (value.markerPage ?? 0) > 0
        ? Math.max(0, Math.min(1, value.markerOffset ?? 0))
        : undefined,
      totalPages: Number.isInteger(value.totalPages) ? Math.max(0, value.totalPages ?? 0) : 0,
      updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : new Date(0).toISOString(),
    };
  } catch {
    return null;
  }
}
