import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import type { KnowledgeCard } from "@/types/knowledge-card";
import type { Paper } from "@/types/paper";

export function KnowledgeCardItem({ card, paper, projectNames, sourceText }: { card: KnowledgeCard; paper?: Paper; projectNames: string[]; sourceText?: string | null }) {
  return (
    <Link href={`/cards/${card.id}`} className="block h-full">
      <Card className="h-full transition-colors hover:bg-accent/40">
        <CardContent className="space-y-3 p-4">
          <blockquote className="line-clamp-5 rounded-xl bg-muted/35 px-3 py-2.5 text-sm leading-relaxed text-foreground select-text"><span aria-hidden="true" className="mr-1 font-serif text-lg text-primary/60">“</span>{sourceText || "暂无原文摘录"}<span aria-hidden="true" className="ml-1 font-serif text-lg text-primary/60">”</span></blockquote>
          <div className="space-y-1.5 border-t pt-3">
            <h2 className="line-clamp-2 text-sm font-semibold">{card.title}</h2>
            {card.content && <p className="line-clamp-3 whitespace-pre-wrap text-sm text-muted-foreground">{card.content}</p>}
            {card.tags.length > 0 && <div className="flex flex-wrap gap-1">{card.tags.map((tag) => <span key={tag} className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">{tag}</span>)}</div>}
          </div>
          <div className="space-y-1 text-xs text-muted-foreground">
            {paper && <p className="line-clamp-2" data-tooltip={paper.title}>原文标题 · {paper.title}</p>}
            {paper?.publication_source && <p>来源 · {paper.publication_source}</p>}
            <p className="line-clamp-2">Project · {projectNames.join("、") || "未关联"}</p>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}
