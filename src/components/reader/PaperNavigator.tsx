"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ChevronDown, ChevronRight, ListTree, Network, Search, Sparkles, X } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Button } from "@/components/ui/button";
import { readPdfOutline, type OutlineEntry, type OutlineResult } from "@/lib/pdf/outline";
import { generatePaperFrameworkAction, type FrameworkNode } from "@/features/papers/paper-framework-action";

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
  const [nodes, setNodes] = useState<FrameworkNode[] | null>(null);
  const [generating, setGenerating] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setOutline(null); setNodes(null); setError(null); }, [document]);
  useEffect(() => {
    if (!savedFramework || !document) return;
    try {
      const cached: unknown = JSON.parse(savedFramework);
      if (Array.isArray(cached)) setNodes(cached.filter((node): node is FrameworkNode =>
        node && typeof node.role === "string" && typeof node.title === "string" && typeof node.summary === "string" && Number.isInteger(node.page) && node.page >= 1 && node.page <= document.numPages));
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
    try { setNodes(await generatePaperFrameworkAction(paperId, force)); }
    catch (err) { setError(err instanceof Error ? err.message : "思路图生成失败，请重试。"); }
    finally { setGenerating(false); }
  }

  return <div ref={panelRef} className="absolute left-2 top-3 z-30">
    <Button size="icon" variant="outline" className="rounded-xl bg-background/95 shadow-sm" aria-label="目录与思路图" aria-expanded={open} aria-controls="paper-navigator" disabled={!document} onClick={() => { setError(null); setOpen(v => !v); }}><ListTree /></Button>
    {open && <section id="paper-navigator" aria-label="论文导航" className="absolute left-0 top-11 flex max-h-[min(76vh,680px)] w-[min(400px,calc(100vw-88px))] flex-col rounded-2xl border bg-background/95 shadow-xl backdrop-blur-md">
      <div className="flex items-center gap-3 px-3 pt-2">
        <div role="tablist" aria-label="导航形式" className="flex flex-1 gap-4">
          {([ ["outline", "目录", ListTree], ["map", "思路图", Network] ] as const).map(([value, label, Icon]) => <button key={value} role="tab" aria-selected={mode === value} onClick={() => setMode(value)} className={`flex items-center gap-1.5 border-b-2 pb-2 text-sm ${mode === value ? "border-primary text-primary" : "border-transparent text-muted-foreground"}`}><Icon className="h-3.5 w-3.5" />{label}</button>)}
        </div>
        <Button size="icon" variant="ghost" aria-label="收起论文导航" onClick={() => setOpen(false)}><X /></Button>
      </div>
      {mode === "outline" && <div className="relative mx-3 mb-1"><Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" /><input aria-label="搜索章节" placeholder="查找章节…" value={query} onChange={event => setQuery(event.target.value)} className="h-8 w-full rounded-lg bg-muted/50 pl-7 pr-3 text-xs outline-none focus:ring-1 focus:ring-primary" /></div>}
      <div className="min-h-0 overflow-y-auto px-2 pb-3">
        {!outline && !error && <p role="status" className="p-3 text-xs text-muted-foreground">正在识别章节…</p>}
        {error && <p role="alert" className="p-3 text-xs text-destructive">{error}</p>}
        {mode === "outline" ? <nav aria-label="论文章节">{visible.map(entry => {
          const index = entries.indexOf(entry);
          const hasChildren = entries[index + 1]?.level > entry.level;
          return <div key={entry.id} className={`group flex items-center rounded-md hover:bg-muted ${entry.id === active ? "bg-primary/5 text-primary" : "text-foreground/80"}`} style={{ paddingLeft: 3 + Math.min(entry.level, 4) * 11 }}>
            {hasChildren ? <button type="button" className="flex h-6 w-5 shrink-0 items-center justify-center text-muted-foreground" aria-label={`${collapsed.has(entry.id) ? "展开" : "收起"}${entry.title}`} aria-expanded={!collapsed.has(entry.id)} onClick={() => toggleSection(entry.id)}>{collapsed.has(entry.id) ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}</button> : <span className="w-5 shrink-0" />}
            <button onClick={() => jump(entry)} aria-current={entry.id === active ? "location" : undefined} className="flex min-w-0 flex-1 items-start gap-2 py-1.5 pr-2 text-left text-xs leading-4"><span className="min-w-0 flex-1 truncate">{entry.title}</span><span className="shrink-0 tabular-nums text-[11px] text-muted-foreground">{entry.page}</span></button>
          </div>;
        })}{outline && !visible.length && <p className="p-3 text-xs text-muted-foreground">没有匹配的章节</p>}</nav> : <>
          <div className="mx-1 mb-3 rounded-xl bg-primary/5 p-3 text-sm font-medium leading-relaxed">{title}</div>
          {nodes ? <div className="mx-2">
            {nodes.map((node, index) => <div key={`idea-${index}`}>
              <button onClick={() => jump({ page: node.page, top: 0 })} className="w-full rounded-xl border border-border/60 bg-background p-3 text-left transition-colors hover:border-primary/30 hover:bg-muted/40">
                <span className="inline-flex rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">{node.role}</span>
                <span className="mt-1.5 block text-sm font-semibold">{node.title}</span>
                <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{node.summary}</span>
                <span className="mt-1.5 block text-[10px] text-muted-foreground">原文第 {node.page} 页 ↗</span>
              </button>
              {index < nodes.length - 1 && <div className="flex flex-col items-center py-1 text-primary/60"><ArrowDown className="h-3.5 w-3.5" />{node.relation && <span className="max-w-[260px] text-center text-[10px] leading-4">{node.relation}</span>}</div>}
            </div>)}
          </div> : <div className="mx-2 rounded-xl border border-dashed bg-muted/20 p-4">
            <p className="text-xs font-medium">生成整篇论文的论证路径</p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">不是章节目录，而是提炼作者如何从研究缺口推导问题、方法、证据和结论。</p>
            <div className="mt-3 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground"><span>研究缺口</span><ChevronRight className="h-3 w-3" /><span>核心问题</span><ChevronRight className="h-3 w-3" /><span>方法与证据</span><ChevronRight className="h-3 w-3" /><span>发现与贡献</span></div>
          </div>}
          <Button className="mt-3 w-full" variant={nodes ? "outline" : "default"} size="sm" disabled={generating || !document} onClick={() => void generateFramework(Boolean(nodes))}><Sparkles className={generating ? "animate-pulse" : ""} />{generating ? "正在重建论证路径…" : nodes ? "重新生成思路图" : "AI 生成思路图"}</Button>
          <p className="px-2 pt-1 text-[10px] leading-relaxed text-muted-foreground">会将正文节选发送至已配置的模型，结果保存后无需重复生成。</p>
        </>}
        {outline?.source === "pages" && <p className="mt-3 px-2 text-[10px] text-muted-foreground">未识别到章节标题，暂按页导航。</p>}
        {outline?.source === "headings" && mode === "outline" && <p className="mt-3 px-2 text-[10px] text-muted-foreground">根据正文标题识别，可能存在遗漏。</p>}
      </div>
    </section>}
  </div>;
}
