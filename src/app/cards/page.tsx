import { listCards } from "@/features/knowledge-cards/knowledge-card-service";
import { listPapers } from "@/features/papers/paper-service";
import { listProjects } from "@/features/projects/project-service";
import { listCardHighlightTexts } from "@/features/highlights/highlight-service";
import { KnowledgeCardList } from "@/components/cards/KnowledgeCardList";
import { DatabaseStaleNotice } from "@/components/ui/database-stale-notice";
import { tryDatabaseReadState } from "@/lib/db/client";
import { DatabaseUnavailable } from "@/components/ui/database-unavailable";

export const dynamic = "force-dynamic";

export default async function CardsPage() {
  const read = await tryDatabaseReadState(async () => {
    const [cards, papers, projects] = await Promise.all([listCards(), listPapers(), listProjects()]);
    const highlightTexts = await listCardHighlightTexts(cards.filter((card) => !card.source_text && card.highlight_id).map((card) => card.highlight_id!));
    return { cards, papers, projects, highlightTexts };
  });
  if (read.unavailable) return <DatabaseUnavailable />;
  const { result: { cards, papers, projects, highlightTexts }, stale } = read;

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-6">
      <h1 className="text-2xl font-bold">Knowledge Cards</h1>
      {stale && <DatabaseStaleNotice />}
      <KnowledgeCardList cards={cards} papers={papers} projects={projects} highlightTexts={highlightTexts} />
    </div>
  );
}
