"use client";

import type { PointerEvent as ReactPointerEvent } from "react";
import { Flag } from "lucide-react";

export function ReadingMarker({ page, offset, compact = false, onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onPointerEnter, onPointerLeave }: {
  paperId: string;
  page: number;
  offset: number;
  compact?: boolean;
  onPointerDown?: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerMove?: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerUp?: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerCancel?: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerEnter?: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerLeave?: (event: ReactPointerEvent<HTMLButtonElement>) => void;
}) {
  const draggable = Boolean(onPointerDown);
  return <div
    className="pointer-events-none absolute inset-x-0 z-20 flex items-center text-primary"
    style={{ top: `${offset * 100}%` }}
    aria-label={`阅读标记：第 ${page} 页`}
  >
    <button
      type="button"
      className={`relative pointer-events-auto flex -translate-y-1/2 items-center justify-center rounded-r-md bg-primary text-primary-foreground shadow-sm before:absolute before:-inset-2 before:content-[''] ${draggable ? "cursor-grab active:cursor-grabbing" : "cursor-default"} ${compact ? "h-5 w-5" : "h-6 w-6"}`}
      aria-label="拖动阅读标记"
      data-tooltip="拖动到新的行间位置"
      onPointerDown={(event) => { event.stopPropagation(); onPointerDown?.(event); }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    ><Flag className={compact ? "h-3 w-3 fill-current" : "h-3.5 w-3.5 fill-current"} /></button>
    <span className="h-0.5 flex-1 bg-primary/60" />
  </div>;
}
