import { notFound } from "next/navigation";
import { getCard } from "@/features/knowledge-cards/knowledge-card-service";
import { getPaper } from "@/features/papers/paper-service";
import { listProjects } from "@/features/projects/project-service";
import { listHighlights } from "@/features/highlights/highlight-service";
import { KnowledgeCardDetail } from "@/components/cards/KnowledgeCardDetail";
import { DatabaseStaleNotice } from "@/components/ui/database-stale-notice";
import { tryDatabaseReadState } from "@/lib/db/client";
import { DatabaseUnavailable } from "@/components/ui/database-unavailable";

export const dynamic = "force-dynamic";

export default async function CardDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const cardRead = await tryDatabaseReadState(() => getCard(id));
  if (cardRead.unavailable) return <DatabaseUnavailable />;
  const { result: card, stale: cardStale } = cardRead;
  if (!card) notFound();

  const relatedRead = await tryDatabaseReadState(() => Promise.all([
    card.paper_id ? getPaper(card.paper_id) : Promise.resolve(null),
    listProjects(),
    card.paper_id ? listHighlights(card.paper_id) : Promise.resolve([]),
  ]));
  if (relatedRead.unavailable) return <DatabaseUnavailable />;
  const { result: [sourcePaper, projects, sourceHighlights], stale: relatedStale } = relatedRead;
  const sourceHighlight = sourceHighlights.find((highlight) => highlight.id === card.highlight_id) ?? null;

  return (
    <div className="h-[calc(100vh-3.5rem)] min-h-[600px]">
      {(cardStale || relatedStale) && <DatabaseStaleNotice />}
      <KnowledgeCardDetail
        card={card}
        sourcePaper={sourcePaper}
        sourceHighlight={sourceHighlight}
        sourceHighlights={sourceHighlights}
        projects={projects}
      />
    </div>
  );
}
