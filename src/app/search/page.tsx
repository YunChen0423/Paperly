import Link from "next/link";
import { ArrowUpRight, FileSearch, Highlighter, NotebookPen, Search, Sparkles, StickyNote } from "lucide-react";
import { unifiedSearch, type SearchHitKind } from "@/features/search/search-service";
import { SearchIndexButton } from "@/components/search/SearchIndexButton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const dynamic = "force-dynamic";
export const maxDuration = 900;

const hitIcons: Record<SearchHitKind, typeof Search> = {
  metadata: FileSearch,
  pdf: Search,
  highlight: Highlighter,
  card: StickyNote,
  notes: NotebookPen,
  ai: Sparkles,
};

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const query = (await searchParams).q?.trim() ?? "";
  const result = await unifiedSearch(query);

  return <div className="mx-auto w-full max-w-5xl space-y-6 p-6 lg:p-8">
    <header className="space-y-1">
      <div className="flex items-center gap-2"><h1 className="text-2xl font-bold">Full-text Search</h1><Badge variant="secondary">开发中</Badge></div>
      <p className="text-sm text-muted-foreground">一次搜索论文信息、PDF 正文、笔记、高亮、知识卡片和 AI 字段。</p>
    </header>

    <form action="/search" className="flex gap-2">
      <div className="relative min-w-0 flex-1">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input name="q" defaultValue={query} autoFocus placeholder="搜索一个概念、方法、作者或原文片段…" className="h-11 pl-10" />
      </div>
      <Button type="submit" className="h-11 px-6">搜索</Button>
    </form>

    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/25 px-4 py-3">
      <p className="text-sm text-muted-foreground">
        已建立 <span className="font-medium text-foreground">{result.indexedPapers}</span> 篇 PDF 全文索引
        {result.missingIndexPaperIds.length > 0 && <>，另有 <span className="font-medium text-foreground">{result.missingIndexPaperIds.length}</span> 篇待建立</>}
      </p>
      {result.missingIndexPaperIds.length > 0 && <SearchIndexButton paperIds={result.missingIndexPaperIds} />}
    </div>

    {!query ? <div className="rounded-2xl border border-dashed p-12 text-center">
      <Search className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
      <p className="font-medium">输入关键词开始搜索</p>
      <p className="mt-1 text-sm text-muted-foreground">正文命中会精确显示页码，并可直接打开对应 PDF 页面。</p>
    </div> : result.groups.length === 0 ? <div className="rounded-2xl border border-dashed p-12 text-center text-sm text-muted-foreground">没有找到“{query}”。可以换一个说法，或先补建全文索引。</div> : <section className="space-y-4">
      <p className="text-sm text-muted-foreground">在 {result.groups.length} 篇论文中找到 {result.totalHits} 条结果</p>
      {result.groups.map((group) => <article key={group.paper.id} className="overflow-hidden rounded-2xl border bg-background shadow-sm">
        <div className="flex items-start justify-between gap-4 border-b bg-muted/20 px-5 py-4">
          <div className="min-w-0">
            <Link href={`/papers/${group.paper.id}`} className="font-semibold hover:text-primary hover:underline">{group.paper.chinese_title || group.paper.title}</Link>
            {group.paper.chinese_title && <p className="mt-1 truncate text-xs text-muted-foreground">{group.paper.title}</p>}
          </div>
          <Badge variant="secondary" className="shrink-0">{group.hits.length} 条</Badge>
        </div>
        <div className="divide-y">
          {group.hits.map((hit) => {
            const Icon = hitIcons[hit.kind];
            return <Link key={hit.id} href={hit.href} className="group flex gap-3 px-5 py-4 hover:bg-muted/35">
              <span className="mt-0.5 rounded-lg bg-primary/10 p-2 text-primary"><Icon className="h-4 w-4" /></span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2 text-sm font-medium"><span>{hit.title}</span><span className="text-xs font-normal text-muted-foreground">{hit.label}</span></span>
                <span className="mt-1 block text-sm leading-6 text-muted-foreground">{hit.snippet}</span>
              </span>
              <ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
            </Link>;
          })}
        </div>
      </article>)}
    </section>}
  </div>;
}
