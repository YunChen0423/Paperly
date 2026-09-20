"use client";

import { FileText, Highlighter, StickyNote } from "lucide-react";
import { Button } from "@/components/ui/button";

export function SelectionMenu({
  x,
  y,
  onHighlight,
  onNote,
  onMakeCard,
}: {
  x: number;
  y: number;
  onHighlight: () => void;
  onNote: () => void;
  onMakeCard: () => void;
}) {
  return (
    <div
      className="fixed z-50 flex gap-1 rounded-md border bg-popover p-1 shadow-md"
      style={{ left: x, top: y }}
    >
      <Button variant="ghost" size="sm" onClick={onHighlight}>
        <Highlighter />
        Highlight
      </Button>
      <Button variant="ghost" size="sm" onClick={onNote}>
        <StickyNote />
        Note
      </Button>
      <Button variant="ghost" size="sm" onClick={onMakeCard}>
        <FileText />
        Make Card
      </Button>
    </div>
  );
}
