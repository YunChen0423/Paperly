"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, BookOpen, Network, Search } from "lucide-react";
import type { CitationGraph } from "@/features/search/search-service";
import { Badge } from "@/components/ui/badge";

function keywordOverlap(left: string[], right: string[]): number {
  const a = new Set(left.map((value) => value.normalize("NFKC").toLocaleLowerCase()));
  const b = new Set(right.map((value) => value.normalize("NFKC").toLocaleLowerCase()));
  if (!a.size || !b.size) return 0;
  return [...a].filter((value) => b.has(value)).length / new Set([...a, ...b]).size;
}

export function CitationNetwork({ graph, initialPaperId }: { graph: CitationGraph; initialPaperId?: string }) {
  const [selectedId, setSelectedId] = useState(initialPaperId && graph.nodes.some((node) => node.id === initialPaperId) ? initialPaperId : graph.nodes[0]?.id ?? "");
  const selected = graph.nodes.find((node) => node.id === selectedId);
  const relationships = useMemo(() => {
    if (!selected) return [];
    return graph.nodes.filter((node) => node.id !== selected.id).map((node) => {
      const outgoing = graph.edges.some((edge) => edge.source === selected.id && edge.target === node.id);
      const incoming = graph.edges.some((edge) => edge.source === node.id && edge.target === selected.id);
      const overlap = keywordOverlap(selected.keywords, node.keywords);
      const score = (outgoing ? 10 : 0) + (incoming ? 8 : 0) + overlap * 5;
      const reasons = [outgoing && "本论文引用", incoming && "被库内论文引用", overlap > 0 && `共享关键词 ${Math.round(overlap * 100)}%`].filter(Boolean) as string[];
      return { node, outgoing, incoming, overlap, score, reasons };
    }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 8);
  }, [graph.edges, graph.nodes, selected]);

  if (!selected) return <div className="rounded-2xl border border-dashed p-12 text-center text-muted-foreground">论文库还是空的，导入论文后即可建立引用网络。</div>;

  const visible = relationships.slice(0, 6);
  const positions = visible.map((_, index) => {
    const angle = -Math.PI / 2 + (Math.PI * 2 * index) / Math.max(visible.length, 1);
    return { x: 50 + Math.cos(angle) * 37, y: 50 + Math.sin(angle) * 36 };
  });
  const references = graph.externalReferences[selected.id] ?? [];

  return <div className="grid gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,.85fr)]">
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">引用关系</h2>
          <p className="text-sm text-muted-foreground">选择一篇论文，查看它与库内论文的引用方向。</p>
        </div>
        <label className="relative min-w-[260px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <select aria-label="选择中心论文" value={selectedId} onChange={(event) => setSelectedId(event.target.value)} className="h-10 w-full appearance-none rounded-md border bg-background pl-9 pr-8 text-sm outline-none focus:ring-1 focus:ring-ring">
            {graph.nodes.map((node) => <option key={node.id} value={node.id}>{node.chineseTitle || node.title}</option>)}
          </select>
        </label>
      </div>

      <div className="relative h-[500px] overflow-hidden rounded-2xl border bg-[radial-gradient(circle_at_center,hsl(var(--primary)/.08),transparent_55%)]">
        {visible.length === 0 ? <div className="absolute inset-0 flex items-end justify-center pb-16 text-sm text-muted-foreground">暂无可连线的库内论文；建立更多全文索引或导入相关论文后会自动出现。</div> : null}
        <svg aria-hidden="true" className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
          <defs><marker id="citation-arrow" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto"><path d="M0,0 L5,2.5 L0,5 Z" className="fill-primary/60" /></marker></defs>
          {visible.map((relationship, index) => {
            const point = positions[index];
            return <g key={relationship.node.id}>
              {relationship.outgoing && <line x1="50" y1="50" x2={point.x} y2={point.y} className="stroke-primary/50" strokeWidth="0.5" markerEnd="url(#citation-arrow)" />}
              {relationship.incoming && <line x1={point.x} y1={point.y} x2="50" y2="50" className="stroke-primary/50" strokeWidth="0.5" markerEnd="url(#citation-arrow)" />}
              {!relationship.outgoing && !relationship.incoming && <line x1="50" y1="50" x2={point.x} y2={point.y} className="stroke-muted-foreground/25" strokeWidth="0.35" strokeDasharray="2 2" />}
            </g>;
          })}
        </svg>

        <Link href={`/papers/${selected.id}`} className="absolute left-1/2 top-1/2 z-10 flex w-48 -translate-x-1/2 -translate-y-1/2 flex-col items-center rounded-2xl border-2 border-primary bg-background p-4 text-center shadow-lg hover:bg-accent">
          <Network className="mb-2 h-5 w-5 text-primary" />
          <span className="line-clamp-3 text-sm font-semibold">{selected.chineseTitle || selected.title}</span>
          <span className="mt-2 text-[11px] text-muted-foreground">中心论文</span>
        </Link>

        {visible.map((relationship, index) => <button key={relationship.node.id} type="button" onClick={() => setSelectedId(relationship.node.id)} style={{ left: `${positions[index].x}%`, top: `${positions[index].y}%` }} className="absolute z-10 w-40 -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-background p-3 text-left shadow-sm transition hover:border-primary hover:shadow-md">
          <span className="line-clamp-3 text-xs font-medium">{relationship.node.chineseTitle || relationship.node.title}</span>
          <span className="mt-2 flex items-center gap-1 text-[10px] text-muted-foreground">
            {relationship.outgoing ? <><ArrowUpRight className="h-3 w-3" /> 引用</> : relationship.incoming ? <><ArrowDownLeft className="h-3 w-3" /> 被引用</> : "关键词相关"}
          </span>
        </button>)}
      </div>
      <p className="text-xs text-muted-foreground">实线箭头表示从引用方指向被引用方；虚线表示基于关键词的相关关系。</p>
    </section>

    <aside className="space-y-5">
      <section className="rounded-2xl border p-5">
        <div className="mb-4 flex items-center justify-between gap-2"><h2 className="font-semibold">相关论文</h2><Badge variant="secondary">{relationships.length}</Badge></div>
        {relationships.length === 0 ? <p className="text-sm leading-6 text-muted-foreground">暂未在论文库中找到直接引用或关键词重合的论文。</p> : <div className="space-y-1">
          {relationships.map(({ node, reasons }) => <Link key={node.id} href={`/papers/${node.id}`} className="block rounded-xl p-3 hover:bg-muted">
            <p className="line-clamp-2 text-sm font-medium">{node.chineseTitle || node.title}</p>
            <p className="mt-1 text-xs text-muted-foreground">{reasons.join(" · ")}</p>
          </Link>)}
        </div>}
      </section>

      <section className="rounded-2xl border p-5">
        <div className="mb-4 flex items-center justify-between gap-2"><h2 className="font-semibold">参考文献候选</h2><Badge variant="secondary">{references.length}</Badge></div>
        {!selected.indexed ? <p className="text-sm leading-6 text-muted-foreground">这篇论文尚未建立全文索引，因此还无法提取参考文献。</p> : references.length === 0 ? <p className="text-sm leading-6 text-muted-foreground">没有提取到尚未导入的参考文献。</p> : <div className="max-h-[420px] space-y-2 overflow-auto pr-1">
          {references.map((reference, index) => {
            const content = reference.title || reference.raw;
            return <div key={`${reference.doi ?? "ref"}-${index}`} className="rounded-xl bg-muted/50 p-3">
              <p className="line-clamp-3 text-xs leading-5">{content}</p>
              {reference.doi && <a href={`https://doi.org/${reference.doi}`} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"><BookOpen className="h-3 w-3" /> DOI</a>}
            </div>;
          })}
        </div>}
      </section>
    </aside>
  </div>;
}
