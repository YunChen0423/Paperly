import { notFound } from "next/navigation";
import { getPaper } from "@/features/papers/paper-service";
import { listHighlights } from "@/features/highlights/highlight-service";
import { PDFViewerLoader } from "@/components/reader/PDFViewerLoader";
import { DatabaseStaleNotice } from "@/components/ui/database-stale-notice";
import { tryDatabaseReadState } from "@/lib/db/client";
import { DatabaseUnavailable } from "@/components/ui/database-unavailable";

export const dynamic = "force-dynamic";

export default async function ReaderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string; highlight?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;

  const read = await tryDatabaseReadState(() => Promise.all([
    getPaper(id),
    listHighlights(id),
  ]));
  if (read.unavailable) return <DatabaseUnavailable />;
  const { result: [paper, highlights], stale } = read;
  if (!paper) notFound();

  const initialPage = query.page ? Number.parseInt(query.page, 10) || 1 : 1;

  return (
    <div className="relative h-[calc(100vh-3.5rem)]">
      {stale && <div className="absolute left-4 right-4 top-4 z-40"><DatabaseStaleNotice /></div>}
      <PDFViewerLoader
        paper={paper}
        initialHighlights={highlights}
        initialPage={initialPage}
        initialHighlightId={query.highlight}
      />
    </div>
  );
}
