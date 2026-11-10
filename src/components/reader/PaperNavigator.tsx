"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowRight, Bot, ChartNoAxesColumnIncreasing, ChevronDown, ChevronRight, CircleHelp,
  Database, FlaskConical, GitCompareArrows, History, Lightbulb, Link2, ListTree,
  MessageCircle, Network, NotebookPen, RefreshCw, Search, Sparkles, Tag, TriangleAlert,
  UserRound, UsersRound, Workflow, X, type LucideIcon,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Button } from "@/components/ui/button";
import { readPdfOutline, type OutlineEntry, type OutlineResult } from "@/lib/pdf/outline";
import { generatePaperFrameworkAction } from "@/features/papers/paper-framework-action";
import { parsePaperMap } from "@/lib/papers/paper-map";
import { PAPER_MAP_STAGES, type PaperMap, type PaperMapIcon, type PaperMapStage } from "@/types/paper-map";
import { beginAiActivity } from "@/lib/ai-activity";

const stagePresentation: Record<PaperMapStage, { eyebrow: string; label: string; hint: string; color: string; tint: string }> = {
  why: { eyebrow: "WHY", label: "为什么要研究", hint: "背景与缺口", color: "text-sky-700 dark:text-sky-300", tint: "border-sky-200 bg-sky-50/80 dark:border-sky-900 dark:bg-sky-950/30" },
  rq: { eyebrow: "RQ", label: "要回答什么", hint: "问题与主张", color: "text-violet-700 dark:text-violet-300", tint: "border-violet-200 bg-violet-50/80 dark:border-violet-900 dark:bg-violet-950/30" },
  how: { eyebrow: "HOW", label: "怎么研究", hint: "方法与系统", color: "text-emerald-700 dark:text-emerald-300", tint: "border-emerald-200 bg-emerald-50/80 dark:border-emerald-900 dark:bg-emerald-950/30" },
  what: { eyebrow: "WHAT", label: "发现了什么", hint: "结果与机制", color: "text-amber-700 dark:text-amber-300", tint: "border-amber-200 bg-amber-50/80 dark:border-amber-900 dark:bg-amber-950/30" },
  so_what: { eyebrow: "SO WHAT", label: "意味着什么", hint: "贡献与启示", color: "text-rose-700 dark:text-rose-300", tint: "border-rose-200 bg-rose-50/80 dark:border-rose-900 dark:bg-rose-950/30" },
};

const iconPresentation: Partial<Record<PaperMapIcon, LucideIcon>> = {
  person: UserRound, audience: UsersRound, group: UsersRound, dialogue: MessageCircle,
  question: CircleHelp, search: Search, experiment: FlaskConical, survey: ListTree,
  interview: MessageCircle, diary: NotebookPen, system: Workflow, ai: Bot, workflow: Workflow,
  network: Network, history: History, tag: Tag, data: Database,
  chart: ChartNoAxesColumnIncreasing, comparison: GitCompareArrows, insight: Lightbulb,
  idea: Sparkles, relationship: Link2, loop: RefreshCw, warning: TriangleAlert,
};

export function PaperNavigator({ document, paperId, title, page, savedFramework, onNavigate }: {
  document: PDFDocumentProxy | null; paperId: string; title: string; page: number;
  savedFramework?: string;
  onNavigate: (entry: Pick<OutlineEntry, "page" | "top"> & { title?: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"outline" | "map">("outline");
  const [outline, setOutline] = useState<OutlineResult | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [paperMap, setPaperMap] = useState<PaperMap | null>(null);
  const [generating, setGenerating] = useState(false);
  const [showAllNodes, setShowAllNodes] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setOutline(null); setPaperMap(null); setError(null); setShowAllNodes(false); }, [document]);
  useEffect(() => {
    if (!savedFramework || !document) return;
    try {
      const cached: unknown = JSON.parse(savedFramework);
      setPaperMap(parsePaperMap(cached, document.numPages));
    } catch { /* The user can rebuild an invalid saved framework. */ }
  }, [savedFramework, document]);
  useEffect(() => {
    if (!open || !document || outline) return;
    const controller = new AbortController();
    readPdfOutline(document, controller.signal).then(result => {
      if (!controller.signal.aborted) setOutline(result);
    }).catch(() => { if (!controller.signal.aborted) setError("目录识别失败，请关闭后重新打开。"); });
    return () => controller.abort();
  }, [document, open, outline]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    const outside = (event: PointerEvent) => { if (!panelRef.current?.contains(event.target as Node)) setOpen(false); };
    window.addEventListener("keydown", close);
    window.addEventListener("pointerdown", outside);
    return () => { window.removeEventListener("keydown", close); window.removeEventListener("pointerdown", outside); };
  }, [open]);

  const entries = outline?.entries ?? [];
  const active = [...entries].reverse().find(entry => entry.page <= page)?.id;
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visible = normalizedQuery
    ? entries.filter(entry => entry.title.toLocaleLowerCase().includes(normalizedQuery))
    : entries.reduce<{ items: OutlineEntry[]; hiddenBelowLevel: number | null }>((state, entry) => {
      if (state.hiddenBelowLevel !== null && entry.level > state.hiddenBelowLevel) return state;
      return {
        items: [...state.items, entry],
        hiddenBelowLevel: collapsed.has(entry.id) ? entry.level : null,
      };
    }, { items: [], hiddenBelowLevel: null }).items;
  const jump = (entry: Pick<OutlineEntry, "page" | "top"> & { title?: string }) => { onNavigate(entry); setOpen(false); };
  const toggleSection = (id: string) => setCollapsed(current => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  async function generateFramework(force = false) {
    setGenerating(true); setError(null);
    const endActivity = beginAiActivity("生成论文图解");
    try { setPaperMap(await generatePaperFrameworkAction(paperId, force)); }
    catch (err) { setError(err instanceof Error ? err.message : "论文图解生成失败，请重试。"); }
    finally { endActivity(); setGenerating(false); }
  }

  return <div ref={panelRef} className="absolute bottom-0 left-2 top-3 z-30">
    <Button size="icon" variant="outline" className="rounded-xl bg-background/95 shadow-sm" aria-label="目录与论文图解" aria-expanded={open} aria-controls="paper-navigator" disabled={!document} onClick={() => { setError(null); setOpen(v => !v); }}><ListTree /></Button>
    {open && <section id="paper-navigator" aria-label="论文导航" className={`absolute bottom-3 left-0 top-11 flex flex-col overflow-hidden rounded-2xl border bg-background/95 shadow-xl backdrop-blur-md transition-[width] ${mode === "map" ? "w-[min(940px,calc(100vw-40px))]" : "w-[min(400px,calc(100vw-88px))]"}`}>
      <div className="flex items-center gap-3 px-3 pt-2">
        <div role="tablist" aria-label="导航形式" className="flex flex-1 gap-4">
          {([ ["outline", "目录", ListTree], ["map", "论文图解", Network] ] as const).map(([value, label, Icon]) => <button key={value} role="tab" aria-selected={mode === value} onClick={() => { setMode(value); setError(null); }} className={`flex items-center gap-1.5 border-b-2 pb-2 text-sm ${mode === value ? "border-primary text-primary" : "border-transparent text-muted-foreground"}`}><Icon className="h-3.5 w-3.5" />{label}</button>)}
        </div>
        <Button size="icon" variant="ghost" aria-label="收起论文导航" onClick={() => setOpen(false)}><X /></Button>
      </div>
      {mode === "outline" && <div className="relative mx-3 mb-1"><Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" /><input aria-label="搜索章节" placeholder="查找章节…" value={query} onChange={event => setQuery(event.target.value)} className="h-8 w-full rounded-lg bg-muted/50 pl-7 pr-3 text-xs outline-none focus:ring-1 focus:ring-primary" /></div>}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {mode === "outline" && !outline && !error && <p role="status" className="p-3 text-xs text-muted-foreground">正在识别章节…</p>}
        {error && <p role="alert" className="p-3 text-xs text-destructive">{error}</p>}
        {mode === "outline" ? <nav aria-label="论文章节">{visible.map(entry => {
          const index = entries.indexOf(entry);
          const hasChildren = entries[index + 1]?.level > entry.level;
          return <div key={entry.id} className={`group flex items-center rounded-md hover:bg-muted ${entry.id === active ? "bg-primary/5 text-primary" : "text-foreground/80"}`} style={{ paddingLeft: 3 + Math.min(entry.level, 4) * 11 }}>
            {hasChildren ? <button type="button" className="flex h-6 w-5 shrink-0 items-center justify-center text-muted-foreground" aria-label={`${collapsed.has(entry.id) ? "展开" : "收起"}${entry.title}`} aria-expanded={!collapsed.has(entry.id)} onClick={() => toggleSection(entry.id)}>{collapsed.has(entry.id) ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}</button> : <span className="w-5 shrink-0" />}
            <button onClick={() => jump(entry)} aria-current={entry.id === active ? "location" : undefined} className="flex min-w-0 flex-1 items-start gap-2 py-1.5 pr-2 text-left text-xs leading-4"><span className="min-w-0 flex-1 truncate">{entry.title}</span><span className="shrink-0 tabular-nums text-[11px] text-muted-foreground">{entry.page}</span></button>
          </div>;
        })}{outline && !visible.length && <p className="p-3 text-xs text-muted-foreground">没有匹配的章节</p>}</nav> : <>
          {paperMap ? <div className="px-1">
            <div className="mb-3 rounded-xl bg-gradient-to-r from-violet-50 to-fuchsia-50 p-3 dark:from-violet-950/40 dark:to-fuchsia-950/30">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">30 秒读懂这篇论文</p>
              <p className="mt-1 text-sm font-semibold leading-relaxed">{paperMap.quickRead.oneSentence}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {paperMap.quickRead.researchObject && <span className="rounded-full bg-background/80 px-2 py-1 text-[10px] text-muted-foreground">对象 · {paperMap.quickRead.researchObject}</span>}
                {paperMap.quickRead.researchMaterial && <span className="rounded-full bg-background/80 px-2 py-1 text-[10px] text-muted-foreground">材料 · {paperMap.quickRead.researchMaterial}</span>}
                {paperMap.quickRead.aiRole && <span className="rounded-full bg-background/80 px-2 py-1 text-[10px] text-muted-foreground">AI · {paperMap.quickRead.aiRole}</span>}
                {paperMap.quickRead.output && <span className="rounded-full bg-background/80 px-2 py-1 text-[10px] text-muted-foreground">产出 · {paperMap.quickRead.output}</span>}
              </div>
            </div>
            <div className="overflow-x-auto pb-1">
              <div className="grid min-w-[830px] grid-cols-5 gap-2">
                {PAPER_MAP_STAGES.map((stage, stageIndex) => {
                  const presentation = stagePresentation[stage];
                  const stageNodes = paperMap.nodes.filter((node) => node.stage === stage && (showAllNodes || node.visual.showOnOverview));
                  const fallbackNodes = stageNodes.length ? stageNodes : paperMap.nodes.filter((node) => node.stage === stage).slice(0, 2);
                  return <section key={stage} aria-label={presentation.label} className="min-w-0">
                    <div className={`relative mb-2 rounded-xl border px-3 py-2 ${presentation.tint}`}>
                      <span className={`text-[10px] font-bold tracking-[0.14em] ${presentation.color}`}>{presentation.eyebrow}</span>
                      <span className="mt-0.5 block text-xs font-semibold">{presentation.label}</span>
                      <span className="block text-[10px] text-muted-foreground">{presentation.hint}</span>
                      {stageIndex < PAPER_MAP_STAGES.length - 1 && <ArrowRight className="absolute -right-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 rounded-full bg-background text-muted-foreground" />}
                    </div>
                    <div className="space-y-2">
                      {fallbackNodes.map((node) => {
                        const Icon = iconPresentation[node.visual.icon] ?? Lightbulb;
                        const evidence = node.evidence[0];
                        return <button key={node.id} onClick={() => jump({ page: evidence.page, top: 0, title: evidence.quote })} className="group w-full rounded-xl border bg-background p-2.5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md" data-tooltip={node.detail || node.summary}>
                          <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${presentation.tint} ${presentation.color}`}><Icon className="h-3.5 w-3.5" /></span>
                          <span className="mt-2 block text-xs font-semibold leading-4">{node.label}</span>
                          <span className="mt-1 block text-[10px] leading-4 text-muted-foreground">{node.summary}</span>
                          <span className={`mt-2 flex items-center gap-1 text-[10px] font-medium ${presentation.color}`}><Search className="h-3 w-3" />定位第 {evidence.page} 页</span>
                        </button>;
                      })}
                    </div>
                  </section>;
                })}
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between gap-3 border-t pt-2">
              <p className="min-w-0 truncate text-[10px] text-muted-foreground" data-tooltip={title}>点击任一卡片可定位并高亮论文依据 · {title}</p>
              <div className="flex shrink-0 gap-1">
                {paperMap.nodes.some((node) => !node.visual.showOnOverview) && <Button variant="ghost" size="sm" className="h-7 text-[10px]" onClick={() => setShowAllNodes((current) => !current)}>{showAllNodes ? "只看主线" : "展开细节"}</Button>}
                <Button variant="ghost" size="sm" className="h-7 text-[10px]" disabled={generating} onClick={() => void generateFramework(true)}><RefreshCw className={generating ? "animate-spin" : ""} />重新生成</Button>
              </div>
            </div>
          </div> : <div className="mx-2 rounded-xl border border-dashed bg-muted/20 p-4">
            <p className="text-sm font-semibold">生成整篇论文的可视化论证地图</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">用五个阶段提炼作者如何从研究缺口走向问题、方法、发现与贡献；每张卡都能回到论文依据。</p>
            <div className="mt-3 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground"><span>WHY</span><ChevronRight className="h-3 w-3" /><span>RQ</span><ChevronRight className="h-3 w-3" /><span>HOW</span><ChevronRight className="h-3 w-3" /><span>WHAT</span><ChevronRight className="h-3 w-3" /><span>SO WHAT</span></div>
            <Button className="mt-4 w-full" size="sm" disabled={generating || !document} onClick={() => void generateFramework(false)}><Sparkles className={generating ? "animate-pulse" : ""} />{generating ? "正在解码整篇论文…" : "AI 生成论文图解"}</Button>
            <p className="pt-2 text-[10px] leading-relaxed text-muted-foreground">会将正文节选发送至已配置的模型，结果保存后无需重复生成。</p>
          </div>}
        </>}
        {outline?.source === "pages" && <p className="mt-3 px-2 text-[10px] text-muted-foreground">未识别到章节标题，暂按页导航。</p>}
        {outline?.source === "headings" && mode === "outline" && <p className="mt-3 px-2 text-[10px] text-muted-foreground">根据正文标题识别，可能存在遗漏。</p>}
      </div>
    </section>}
  </div>;
}
