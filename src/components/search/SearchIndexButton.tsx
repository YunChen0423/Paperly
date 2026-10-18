"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DatabaseZap, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { rebuildMissingPaperIndexesAction } from "@/features/search/search-actions";

export function SearchIndexButton({ paperIds }: { paperIds: string[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  return <div className="flex flex-wrap items-center gap-2">
    <Button type="button" size="sm" variant="outline" disabled={pending || paperIds.length === 0} onClick={() => startTransition(async () => {
      setMessage(null);
      try {
        const result = await rebuildMissingPaperIndexesAction(paperIds);
        setMessage(result.failed ? `已建立 ${result.indexed} 篇，${result.failed} 篇失败` : `已建立 ${result.indexed} 篇全文索引`);
        router.refresh();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "索引建立失败，请稍后再试");
      }
    })}>
      {pending ? <LoaderCircle className="animate-spin" /> : <DatabaseZap />}
      {pending ? "正在解析 PDF…" : `补建 ${paperIds.length} 篇索引`}
    </Button>
    {message && <span role="status" className="text-xs text-muted-foreground">{message}</span>}
  </div>;
}
