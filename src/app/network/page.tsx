import { CitationNetwork } from "@/components/network/CitationNetwork";
import { SearchIndexButton } from "@/components/search/SearchIndexButton";
import { buildCitationGraph } from "@/features/search/search-service";
import { Badge } from "@/components/ui/badge";

export const dynamic = "force-dynamic";
export const maxDuration = 900;

export default async function NetworkPage({ searchParams }: { searchParams: Promise<{ paper?: string }> }) {
  const query = await searchParams;
  const graph = await buildCitationGraph();
  const missing = graph.nodes.filter((node) => !node.indexed).map((node) => node.id);
  return <div className="mx-auto w-full max-w-7xl space-y-6 p-6 lg:p-8">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-1">
        <div className="flex items-center gap-2"><h1 className="text-2xl font-bold">Citation Network</h1><Badge variant="secondary">开发中</Badge></div>
        <p className="text-sm text-muted-foreground">从 PDF 参考文献中识别库内引用，并结合关键词发现相关工作。</p>
      </div>
      {missing.length > 0 && <SearchIndexButton paperIds={missing} />}
    </header>
    <CitationNetwork graph={graph} initialPaperId={query.paper} />
  </div>;
}
