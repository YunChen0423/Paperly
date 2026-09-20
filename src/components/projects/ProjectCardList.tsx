import { KnowledgeCardItem } from "@/components/cards/KnowledgeCardItem";
import type { KnowledgeCard } from "@/types/knowledge-card";
import type { Paper } from "@/types/paper";

export function ProjectCardList({ cards, papers, projectName, highlightTexts }: { cards: KnowledgeCard[]; papers: Paper[]; projectName: string; highlightTexts: Record<string, string> }) {
  if (cards.length === 0) {
    return <p className="text-sm text-muted-foreground">暂无知识卡片</p>;
  }

  const paperById = new Map(papers.map(paper => [paper.id, paper]));
  return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
    {cards.map(card => <KnowledgeCardItem key={card.id} card={card} paper={card.paper_id ? paperById.get(card.paper_id) : undefined} projectNames={[projectName]} sourceText={card.source_text || (card.highlight_id ? highlightTexts[card.highlight_id] : null)} />)}
  </div>;
}
