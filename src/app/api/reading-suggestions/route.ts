import { getServerClient } from "@/lib/db/client";
import { TABLES } from "@/lib/db/schema";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const client = await getServerClient();
  const { data, error } = await client
    .from(TABLES.papers)
    .select("id,title,chinese_title,pdf_source,publication_source,published_at,reading_status,ai_values,created_at")
    .not("pdf_source", "is", null)
    .neq("reading_status", "Archived")
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const suggestions = (data ?? [])
    .sort((a, b) => {
      const score = (paper: typeof a) =>
        (paper.reading_status === "Reading" ? 100 : 0) +
        (paper.ai_values.__discovery_task_id ? 20 : 0) +
        (paper.reading_status === "To Read" ? 10 : 0);
      return score(b) - score(a) || Date.parse(b.created_at) - Date.parse(a.created_at);
    })
    .slice(0, 8)
    .map((paper) => ({
      id: paper.id,
      title: paper.title,
      chineseTitle: paper.chinese_title,
      publicationSource: paper.publication_source,
      publishedAt: paper.published_at,
      readingStatus: paper.reading_status,
      recommended: Boolean(paper.ai_values.__discovery_task_id),
    }));
  return Response.json({ suggestions });
}
