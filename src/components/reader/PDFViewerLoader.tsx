"use client";

import dynamic from "next/dynamic";
import type { Paper } from "@/types/paper";
import type { Highlight, HighlightPosition } from "@/types/highlight";

const PDFViewer = dynamic(
  () => import("./PDFViewer").then((mod) => mod.PDFViewer),
  { ssr: false },
);

export function PDFViewerLoader({
  paper,
  initialHighlights,
  initialPage,
  initialPageOffset,
  initialHighlightId,
  compact,
  sourceFocus,
  detailMode,
}: {
  paper: Paper;
  initialHighlights: Highlight[];
  initialPage?: number;
  initialPageOffset?: number;
  initialHighlightId?: string;
  compact?: boolean;
  sourceFocus?: { text: string | null; position: HighlightPosition | null };
  detailMode?: boolean;
}) {
  return (
    <PDFViewer
      paper={paper}
      initialHighlights={initialHighlights}
      initialPage={initialPage}
      initialPageOffset={initialPageOffset}
      initialHighlightId={initialHighlightId}
      compact={compact}
      sourceFocus={sourceFocus}
      detailMode={detailMode}
    />
  );
}
