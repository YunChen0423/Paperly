import Link from "next/link";
import type { KnowledgeCard } from "@/types/knowledge-card";
import type { Highlight } from "@/types/highlight";

export function PaperRelatedCards({ cards, highlights }: { cards: KnowledgeCard[]; highlights: Highlight[] }) {
  const highlightText = new Map(highlights.map((highlight) => [highlight.id, highlight.text]));
  return <section className="space-y-2">
    <h2 className="text-sm font-medium">Knowledge Cards <span className="font-normal text-muted-foreground">({cards.length})</span></h2>
    {cards.length === 0 ? <p className="text-xs text-muted-foreground">暂无关联卡片</p> : <div className="space-y-2">{cards.map((card) =>
      <Link key={card.id} href={`/cards/${card.id}`} className="block rounded-md bg-muted/30 p-2.5 hover:bg-muted/60">
        <p className="line-clamp-2 border-l-2 border-primary/40 pl-2 text-sm">{card.source_text || (card.highlight_id ? highlightText.get(card.highlight_id) : null) || card.title}</p>
        <p className="mt-1 truncate pl-2 text-xs text-muted-foreground">{card.title}</p>
      </Link>)}</div>}
  </section>;
}
