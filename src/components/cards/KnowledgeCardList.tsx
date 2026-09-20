"use client";

import { useMemo, useState } from "react";
import { KnowledgeCardItem } from "./KnowledgeCardItem";
import type { KnowledgeCard } from "@/types/knowledge-card";
import type { Paper } from "@/types/paper";
import type { Project } from "@/types/project";

export function KnowledgeCardList({ cards, papers, projects, highlightTexts }: { cards: KnowledgeCard[]; papers: Paper[]; projects: Project[]; highlightTexts: Record<string, string> }) {
  const [query, setQuery] = useState("");
  const [projectId, setProjectId] = useState("");
  const [source, setSource] = useState("");
  const paperById = useMemo(() => new Map(papers.map((paper) => [paper.id, paper])), [papers]);
  const shown = cards.filter((card) => {
    const paper = card.paper_id ? paperById.get(card.paper_id) : undefined;
    const names = projects.filter((project) => card.project_ids.includes(project.id) || paper?.project_ids.includes(project.id)).map((project) => project.name);
    const term = query.trim().toLocaleLowerCase();
    return (!term || [card.title, card.content, card.source_text || (card.highlight_id ? highlightTexts[card.highlight_id] : ""), paper?.title, paper?.chinese_title, paper?.publication_source, ...card.tags, ...names].some((value) => value?.toLocaleLowerCase().includes(term)))
      && (!projectId || card.project_ids.includes(projectId) || paper?.project_ids.includes(projectId))
      && (!source || (source === "linked" ? Boolean(paper) : !paper));
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="search" aria-label="搜索和筛选知识卡片">
        <input aria-label="搜索卡片、原文、论文和来源" placeholder="搜索卡片、原文、论文和来源…" value={query} onChange={(event) => setQuery(event.target.value)} className="h-9 min-w-[220px] flex-1 rounded-md border bg-background px-3 text-sm" />
        <select aria-label="按 Project 筛选" value={projectId} onChange={(event) => setProjectId(event.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm"><option value="">全部 Project</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select>
        <select aria-label="按论文来源筛选" value={source} onChange={(event) => setSource(event.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm"><option value="">全部来源</option><option value="linked">有关联论文</option><option value="unlinked">无关联论文</option></select>
      </div>
      {shown.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((card) => <KnowledgeCardItem key={card.id} card={card} sourceText={card.source_text || (card.highlight_id ? highlightTexts[card.highlight_id] : null)} paper={card.paper_id ? paperById.get(card.paper_id) : undefined} projectNames={projects.filter((project) => card.project_ids.includes(project.id) || (card.paper_id && paperById.get(card.paper_id)?.project_ids.includes(project.id))).map((project) => project.name)} />)}
      </div> : <p className="text-sm text-muted-foreground">{cards.length ? "没有符合条件的卡片" : "暂无知识卡片"}</p>}
    </div>
  );
}
