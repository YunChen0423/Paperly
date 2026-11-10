export const READING_SESSION_KEY = "paperly:reading-session:v1";
export const READING_PROGRESS_EVENT = "paperly:reading-progress";

export type ReadingSession = {
  paperId: string;
  title: string;
  chineseTitle: string | null;
  page: number;
  pageOffset: number;
  markerPage?: number;
  markerOffset?: number;
  totalPages: number;
  updatedAt: string;
};

export function loadReadingSession(): ReadingSession | null {
  if (typeof window === "undefined") return null;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(READING_SESSION_KEY) ?? "null") as Partial<ReadingSession> | null;
    if (!parsed?.paperId || !parsed.title || !Number.isInteger(parsed.page)) return null;
    return {
      paperId: parsed.paperId,
      title: parsed.title,
      chineseTitle: typeof parsed.chineseTitle === "string" ? parsed.chineseTitle : null,
      page: Math.max(1, parsed.page ?? 1),
      pageOffset: Math.max(0, Math.min(1, parsed.pageOffset ?? 0)),
      markerPage: Number.isInteger(parsed.markerPage) && (parsed.markerPage ?? 0) > 0 ? parsed.markerPage : undefined,
      markerOffset: Number.isInteger(parsed.markerPage) && (parsed.markerPage ?? 0) > 0
        ? Math.max(0, Math.min(1, parsed.markerOffset ?? 0))
        : undefined,
      totalPages: Math.max(0, parsed.totalPages ?? 0),
      updatedAt: parsed.updatedAt ?? new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveReadingSession(session: ReadingSession): void {
  if (typeof window === "undefined") return;
  const previous = loadReadingSession();
  const next = previous?.paperId === session.paperId ? {
    ...session,
    markerPage: session.markerPage ?? previous.markerPage,
    markerOffset: session.markerPage ? session.markerOffset : previous.markerOffset,
  } : session;
  window.localStorage.setItem(READING_SESSION_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent<ReadingSession>(READING_PROGRESS_EVENT, { detail: next }));
}
