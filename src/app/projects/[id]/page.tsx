import { notFound } from "next/navigation";
import { getProject } from "@/features/projects/project-service";
import { listPapers } from "@/features/papers/paper-service";
import { listCards } from "@/features/knowledge-cards/knowledge-card-service";
import { listCardHighlightTexts } from "@/features/highlights/highlight-service";
import { ProjectDetail } from "@/components/projects/ProjectDetail";
import { DatabaseStaleNotice } from "@/components/ui/database-stale-notice";
import { tryDatabaseReadState } from "@/lib/db/client";
import { DatabaseUnavailable } from "@/components/ui/database-unavailable";

export const dynamic = "force-dynamic";

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const read = await tryDatabaseReadState(() => Promise.all([
    getProject(id),
    listPapers(),
    listCards(),
  ]));
  if (read.unavailable) return <DatabaseUnavailable />;
  const { result: [project, papers, cards], stale } = read;
  if (!project) notFound();

  const projectPapers = papers.filter((paper) =>
    paper.project_ids.includes(id),
  );
  const paperIds = new Set(projectPapers.map(paper => paper.id));
  const projectCards = cards.filter((card) => card.project_ids.includes(id) || Boolean(card.paper_id && paperIds.has(card.paper_id)));
  const textsRead = await tryDatabaseReadState(() => listCardHighlightTexts(projectCards.filter(card => !card.source_text && card.highlight_id).map(card => card.highlight_id!)));
  if (textsRead.unavailable) return <DatabaseUnavailable />;

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-6">
      {(stale || textsRead.stale) && <DatabaseStaleNotice />}
      <ProjectDetail
        project={project}
        papers={projectPapers}
        cards={projectCards}
        allPapers={papers}
        highlightTexts={textsRead.result}
      />
    </div>
  );
}
