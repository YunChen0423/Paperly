import { notFound } from "next/navigation";
import { FloatingPdfReaderLoader } from "@/components/reading/FloatingPdfReaderLoader";
import { getPaper } from "@/features/papers/paper-service";
import { readPaperReadingProgress } from "@/features/papers/reading-progress";
import { validTranslationVariants } from "@/features/papers/translation-cache";

export const dynamic = "force-dynamic";

export default async function FloatingReaderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string; offset?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const paper = await getPaper(id);
  if (!paper) notFound();
  const saved = readPaperReadingProgress(paper.ai_values);
  const requestedPage = Number.parseInt(query.page || "", 10);
  const initialPage = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : saved?.markerPage ?? saved?.page ?? 1;
  const requestedOffset = Number.parseFloat(query.offset || "");
  const initialPageOffset = Number.isFinite(requestedOffset)
    ? Math.max(0, Math.min(1, requestedOffset))
    : saved?.markerOffset ?? saved?.pageOffset ?? 0;
  const translation = validTranslationVariants(paper.ai_values, paper.pdf_source).hunyuan;
  return <FloatingPdfReaderLoader
    paperId={paper.id}
    title={paper.title}
    chineseTitle={paper.chinese_title}
    initialPage={initialPage}
    initialPageOffset={initialPageOffset}
    initialMarkerPage={saved?.markerPage}
    initialMarkerOffset={saved?.markerOffset}
    initialUrl={translation?.url ?? null}
  />;
}
