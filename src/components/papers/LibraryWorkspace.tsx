"use client";

import { useState } from "react";
import { LayoutGrid, List } from "lucide-react";
import { AddPaperDialog } from "./AddPaperDialog";
import { LibraryTable } from "./LibraryTable";
import { Button } from "@/components/ui/button";
import type { Paper } from "@/types/paper";
import type { Project } from "@/types/project";
import { PaperImportCards } from "./PaperImportProvider";

export function LibraryWorkspace({ papers, projects }: { papers: Paper[]; projects: Project[] }) {
  const [view, setView] = useState<"table" | "cards">("cards");
  return <div className="mx-auto max-w-6xl space-y-4 px-6 pb-6">
    <div className="sticky top-0 z-30 flex items-center justify-between gap-3 bg-background py-6">
      <h1 className="text-2xl font-bold">Library</h1>
      <div className="flex shrink-0 items-center gap-2">
        <div className="flex rounded-md border p-0.5" role="group" aria-label="Library 视图">
          <Button size="sm" variant={view === "table" ? "secondary" : "ghost"} onClick={() => setView("table")} aria-pressed={view === "table"}><List className="h-4 w-4" />表格</Button>
          <Button size="sm" variant={view === "cards" ? "secondary" : "ghost"} onClick={() => setView("cards")} aria-pressed={view === "cards"}><LayoutGrid className="h-4 w-4" />卡片</Button>
        </div>
        <AddPaperDialog />
      </div>
    </div>
    <PaperImportCards />
    <LibraryTable papers={papers} projects={projects} view={view} />
  </div>;
}
