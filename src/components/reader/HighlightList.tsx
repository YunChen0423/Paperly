"use client";

import type { Highlight } from "@/types/highlight";

export function HighlightList({
  highlights,
  onJump,
}: {
  highlights: Highlight[];
  onJump: (highlight: Highlight) => void;
}) {
  if (highlights.length === 0) {
    return <p className="text-sm text-muted-foreground">暂无 Highlight</p>;
  }

  return (
    <div className="space-y-2">
      {highlights.map((highlight) => (
        <button
          key={highlight.id}
          type="button"
          onClick={() => onJump(highlight)}
          className="block w-full rounded-md border p-2 text-left transition-colors hover:bg-accent/50"
        >
          <div className="text-xs text-muted-foreground">
            第 {highlight.page} 页
          </div>
          <div className="line-clamp-3 text-sm">{highlight.text}</div>
          {highlight.note && (
            <div className="mt-1 text-xs text-muted-foreground">
              {highlight.note}
            </div>
          )}
        </button>
      ))}
    </div>
  );
}
