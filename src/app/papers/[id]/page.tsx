import { notFound } from "next/navigation";
import { getPaper } from "@/features/papers/paper-service";
import { listProjects } from "@/features/projects/project-service";
import {
  ensureDefaultFieldDefinitions,
  listFieldDefinitions,
} from "@/features/ai-fields/field-definition-service";
import { PaperHeader } from "@/components/papers/PaperHeader";
import { PaperMetadata } from "@/components/papers/PaperMetadata";
import { AIFieldList } from "@/components/papers/AIFieldList";
import { MyNotesEditor } from "@/components/papers/MyNotesEditor";
import { PDFViewerLoader } from "@/components/reader/PDFViewerLoader";
import { listHighlights } from "@/features/highlights/highlight-service";
import { PaperDetailLayout } from "@/components/papers/PaperDetailLayout";
import { DatabaseStaleNotice } from "@/components/ui/database-stale-notice";
import { tryDatabaseReadState } from "@/lib/db/client";
import { DatabaseUnavailable } from "@/components/ui/database-unavailable";
import { PaperInformationPanel } from "@/components/papers/PaperInformationPanel";
import { PaperRelatedCards } from "@/components/papers/PaperRelatedCards";
import { listCardsForPaper } from "@/features/knowledge-cards/knowledge-card-service";
import { readPaperReadingProgress } from "@/features/papers/reading-progress";

export const dynamic = "force-dynamic";
export const maxDuration = 900;

export default async function PaperDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ importWarning?: string; page?: string; offset?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;

  const read = await tryDatabaseReadState(() => Promise.all([
    getPaper(id),
    listProjects(),
    listFieldDefinitions(),
    listHighlights(id),
    listCardsForPaper(id),
  ]));
  if (read.unavailable) return <DatabaseUnavailable />;
  const { result: [paper, projects, initialFields, highlights, relatedCards], stale } = read;
  if (!paper) notFound();
  const savedProgress = readPaperReadingProgress(paper.ai_values);
  const initialPage = query.page ? Number.parseInt(query.page, 10) || 1 : savedProgress?.markerPage ?? savedProgress?.page ?? 1;
  const requestedOffset = query.offset ? Number.parseFloat(query.offset) : Number.NaN;
  const initialPageOffset = Number.isFinite(requestedOffset)
    ? Math.max(0, Math.min(1, requestedOffset))
    : savedProgress?.markerOffset ?? savedProgress?.pageOffset ?? 0;

  const missingMetadata = [
    !paper.chinese_title && "中文简要标题",
    !paper.publication_source && "来源",
    paper.paper_types.length === 0 && "类型",
    !/^\d{4}-\d{2}/.test(paper.published_at ?? "") && "发布时间（年-月）",
  ].filter(Boolean);

  let fields = initialFields;
  if (fields.length === 0) {
    await ensureDefaultFieldDefinitions();
    fields = await listFieldDefinitions();
  }

  return (
    <PaperDetailLayout title={paper.title} reader={<PDFViewerLoader paper={paper} initialHighlights={highlights} initialPage={initialPage} initialPageOffset={initialPageOffset} detailMode />} information={<PaperInformationPanel paper={paper} projects={projects}
      warning={<>{stale && <DatabaseStaleNotice />}{query.importWarning === "1" && (
        <p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          论文已导入。{missingMetadata.length > 0
            ? `无法从原文可靠识别：${missingMetadata.join("、")}。可手动填写，或按需使用 AI 兜底。`
            : "请检查识别的元数据。"}
        </p>
      )}</>}
      editingContent={<div className="space-y-4"><PaperHeader paper={paper} /><PaperMetadata paper={paper} projects={projects} /></div>}
      aiContent={<AIFieldList paper={paper} fields={fields} />}
      cardsContent={<PaperRelatedCards cards={relatedCards} highlights={highlights} />}
      notesContent={<MyNotesEditor paperId={paper.id} notes={paper.my_notes} />}
    />} />
  );
}
