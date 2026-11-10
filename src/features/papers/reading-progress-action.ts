"use server";

import { getPaper, updatePaper } from "./paper-service";
import { readPaperReadingProgress, READING_PROGRESS_KEY, type PaperReadingProgress } from "./reading-progress";

export async function savePaperReadingProgressAction(
  paperId: string,
  page: number,
  totalPages: number,
  pageOffset = 0,
  marker?: { page: number; offset: number },
): Promise<PaperReadingProgress> {
  const paper = await getPaper(paperId);
  if (!paper) throw new Error("找不到论文");
  const previous = readPaperReadingProgress(paper.ai_values);
  const progress = {
    page: Math.max(1, Math.floor(page)),
    pageOffset: Math.max(0, Math.min(1, pageOffset)),
    totalPages: Math.max(0, Math.floor(totalPages)),
    markerPage: marker ? Math.max(1, Math.floor(marker.page)) : previous?.markerPage,
    markerOffset: marker ? Math.max(0, Math.min(1, marker.offset)) : previous?.markerOffset,
    updatedAt: new Date().toISOString(),
  };
  await updatePaper(paperId, {
    ai_values: {
      ...paper.ai_values,
      [READING_PROGRESS_KEY]: JSON.stringify(progress),
    },
  });
  return progress;
}
