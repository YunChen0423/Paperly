"use client";

import { ChevronLeft, ChevronRight, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function PDFToolbar({
  page,
  numPages,
  onPageChange,
  scale,
  onScaleChange,
}: {
  page: number;
  numPages: number;
  onPageChange: (page: number) => void;
  scale: number;
  onScaleChange: (scale: number) => void;
}) {
  return (
    <div className="flex flex-nowrap items-center gap-2 overflow-x-auto p-2">
      <Button
        variant="outline"
        size="sm"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        <ChevronLeft />
        上一页
      </Button>

      <div className="flex items-center gap-1.5">
        <Input
          className="h-8 w-16 text-center"
          type="number"
          min={1}
          max={numPages}
          value={page}
          onChange={(event) => {
            const value = Number.parseInt(event.target.value, 10);
            if (!Number.isNaN(value)) {
              onPageChange(Math.min(Math.max(value, 1), numPages));
            }
          }}
        />
        <span className="text-sm text-muted-foreground">/ {numPages}</span>
      </div>

      <Button
        variant="outline"
        size="sm"
        disabled={page >= numPages}
        onClick={() => onPageChange(page + 1)}
      >
        下一页
        <ChevronRight />
      </Button>
      <span className="mx-1 h-5 border-l" />
      <Button variant="outline" size="icon" aria-label="缩小 PDF" disabled={scale <= 0.1} onClick={() => onScaleChange(Math.max(0.1, scale - 0.15))}><Minus className="h-4 w-4" /></Button>
      <span className="min-w-12 text-center text-xs tabular-nums">{Math.round(scale * 100)}%</span>
      <Button variant="outline" size="icon" aria-label="放大 PDF" disabled={scale >= 3} onClick={() => onScaleChange(Math.min(3, scale + 0.25))}><Plus className="h-4 w-4" /></Button>
    </div>
  );
}
