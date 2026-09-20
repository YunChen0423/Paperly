import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { PaperThumbnail } from "@/components/papers/PaperThumbnail";
import type { Paper } from "@/types/paper";

export function ProjectPaperList({ papers }: { papers: Paper[] }) {
  if (papers.length === 0) {
    return <p className="text-sm text-muted-foreground">暂无论文</p>;
  }

  return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
    {papers.map(paper => <Link key={paper.id} href={`/papers/${paper.id}`} className="flex min-w-0 flex-col rounded-lg border bg-card p-4 shadow-sm transition-shadow hover:shadow-md">
      {paper.pdf_source && <PaperThumbnail paper={paper} />}
      <h3 className="line-clamp-2 select-text font-semibold leading-snug">{paper.chinese_title || paper.title}</h3>
      {paper.chinese_title && <p className="mt-1 line-clamp-2 select-text text-xs text-muted-foreground">{paper.title}</p>}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {paper.paper_types.map(type => <Badge key={type} variant="secondary">{type}</Badge>)}
        {paper.keywords.slice(0, 2).map(keyword => <Badge key={keyword} variant="outline" className="max-w-full truncate">{keyword}</Badge>)}
      </div>
      <div className="mt-auto space-y-1 pt-4 text-xs text-muted-foreground">
        <p className="truncate">{paper.publication_source || "来源待补充"}{paper.published_at ? ` · ${paper.published_at}` : ""}</p>
        <p>添加于 {new Date(paper.created_at).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" })} · {paper.reading_status}</p>
      </div>
    </Link>)}
  </div>;
}
