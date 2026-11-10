"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ExternalLink, Network, PanelRightClose, Pencil, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Paper } from "@/types/paper";
import type { Project } from "@/types/project";
import { ReadingStatusSelect } from "./ReadingStatus";
import { PaperCoverEditor } from "./PaperCoverEditor";
import { useCollapsePaperInformation } from "./PaperDetailLayout";
import { completePaperMetadataAction, generateChineseTitleAction } from "@/features/papers/paper-actions";

export function PaperInformationPanel({ paper, projects, warning, editingContent, aiContent, cardsContent, notesContent }: {
  paper: Paper;
  projects: Project[];
  warning?: React.ReactNode;
  editingContent: React.ReactNode;
  aiContent: React.ReactNode;
  cardsContent: React.ReactNode;
  notesContent: React.ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const router = useRouter();
  const attemptedAutomaticCompletion = useRef(false);
  const collapseInformation = useCollapsePaperInformation();
  const metadataIncomplete = !paper.chinese_title || !paper.publication_source ||
    !/^\d{4}-\d{2}/.test(paper.published_at ?? "") || paper.paper_types.length === 0 ||
    (paper.keywords.length === 0 && paper.ai_values.__keywords_checked !== "v3");

  useEffect(() => {
    if (!metadataIncomplete || attemptedAutomaticCompletion.current) return;
    attemptedAutomaticCompletion.current = true;
    const action = paper.pdf_source
      ? completePaperMetadataAction(paper.id)
      : !paper.chinese_title
        ? generateChineseTitleAction(paper.id)
        : Promise.resolve();
    void action.then(() => router.refresh()).catch((error) => console.error("自动补全论文信息失败", error));
  }, [metadataIncomplete, paper.chinese_title, paper.id, paper.pdf_source, router]);

  return <Tabs defaultValue="basic" className="min-w-0">
    <div className="mb-5 flex items-center gap-1 border-b">
    <TabsList className="flex h-auto min-w-0 flex-1 justify-start gap-2 overflow-x-auto rounded-none bg-transparent p-0">
      {[["basic", "基础信息"], ["ai", "核心内容"], ["cards", "Knowledge Cards"], ["notes", "My Notes"]].map(([value, label]) =>
        <TabsTrigger key={value} value={value} className="min-w-fit rounded-none border-b-2 border-transparent bg-transparent px-1.5 py-2 text-xs font-medium text-muted-foreground shadow-none transition-colors hover:text-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none">{label}</TabsTrigger>)}
    </TabsList>
    {collapseInformation && <button type="button" onClick={collapseInformation} aria-label="收起论文信息栏" data-tooltip="收起论文信息栏" className="shrink-0 rounded p-1.5 text-muted-foreground hover:bg-muted/40 hover:text-foreground"><PanelRightClose className="h-4 w-4" /></button>}
    </div>
    <TabsContent value="basic" className="space-y-4">
      {warning}
      <PaperCoverEditor paper={paper} />
      {editing ? <>
        <div className="flex justify-end"><Button size="sm" variant="ghost" onClick={() => setEditing(false)}><X className="h-3.5 w-3.5" />完成编辑</Button></div>
        {editingContent}
      </> : <>
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1 select-text">
            <h1 className="break-words text-lg font-semibold leading-snug">{paper.chinese_title || paper.title}</h1>
            {paper.chinese_title && <p className="mt-1 break-words text-sm leading-relaxed text-muted-foreground">{paper.title}</p>}
          </div>
          <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" data-tooltip="编辑基础信息" aria-label="编辑基础信息" onClick={() => setEditing(true)}><Pencil className="h-3.5 w-3.5" /></Button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {paper.paper_types.map(type => <Badge key={type} variant="secondary">{type}</Badge>)}
          {paper.keywords.map(keyword => <Badge key={keyword} variant="outline">{keyword}</Badge>)}
        </div>
        <div className="space-y-1 text-sm text-muted-foreground select-text">
          <p>{paper.publication_source || "来源待补充"}{paper.published_at ? ` · ${paper.published_at}` : ""}</p>
          {paper.project_ids.length > 0 && <p>Project · {projects.filter(project => paper.project_ids.includes(project.id)).map(project => project.name).join("、")}</p>}
          <p>添加于 {new Date(paper.created_at).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" })}</p>
        </div>
        <div className="flex items-center gap-2"><ReadingStatusSelect paperId={paper.id} status={paper.reading_status} />
          <Button variant="outline" size="sm" asChild><Link href={`/network?paper=${paper.id}`}><Network className="h-4 w-4" />引用网络</Link></Button>
          {paper.website_url && <Button variant="outline" size="sm" asChild><a href={paper.website_url} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" />官网</a></Button>}
        </div>
      </>}
    </TabsContent>
    <TabsContent value="ai">{aiContent}</TabsContent>
    <TabsContent value="cards">{cardsContent}</TabsContent>
    <TabsContent value="notes">{notesContent}</TabsContent>
  </Tabs>;
}
