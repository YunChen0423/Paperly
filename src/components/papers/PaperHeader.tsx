"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, LoaderCircle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  deletePaperAction,
  completePaperMetadataAction,
  generateChineseTitleAction,
} from "@/features/papers/paper-actions";
import type { Paper } from "@/types/paper";
import { ReadingStatusSelect } from "./ReadingStatus";

export function PaperHeader({ paper }: { paper: Paper }) {
  const router = useRouter();
  const [generating, setGenerating] = useState(false);
  const attemptedAutomaticCompletion = useRef(false);
  const [deleting, setDeleting] = useState(false);

  const metadataIncomplete = !paper.chinese_title || !paper.publication_source ||
    !/^\d{4}-\d{2}/.test(paper.published_at ?? "") || paper.paper_types.length === 0;

  useEffect(() => {
    if (!metadataIncomplete || attemptedAutomaticCompletion.current) return;
    attemptedAutomaticCompletion.current = true;
    setGenerating(true);
    const action = paper.pdf_source
      ? completePaperMetadataAction(paper.id)
      : !paper.chinese_title
        ? generateChineseTitleAction(paper.id)
        : Promise.resolve();
    void action
      .then(() => router.refresh())
      .catch((error) => console.error("自动补全论文信息失败", error))
      .finally(() => setGenerating(false));
  }, [metadataIncomplete, paper.chinese_title, paper.id, paper.pdf_source, router]);

  async function handleDelete() {
    const confirmed = window.confirm(
      "确定删除这篇论文？相关 Highlight 会被删除，Knowledge Card 保留但失去来源链接。",
    );
    if (!confirmed) return;

    setDeleting(true);
    try {
      await deletePaperAction(paper.id);
      router.push("/library");
    } catch (error) {
      console.error("删除论文失败", error);
      setDeleting(false);
    }
  }

  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="select-text text-lg font-semibold leading-snug">{paper.title}</h1>
        <p className="mt-1 text-xs text-muted-foreground">
          添加时间：<time dateTime={paper.created_at}>{new Date(paper.created_at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}</time>
        </p>
        {paper.chinese_title ? (
          <div className="mt-1">
            <p className="select-text text-sm text-muted-foreground">{paper.chinese_title}</p>
            {generating && <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
              正在自动补全其他论文信息…
            </p>}
          </div>
        ) : (
          paper.title && <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
            {generating && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
            {generating ? "正在自动识别完整信息…" : "信息将在后台自动补全"}
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <ReadingStatusSelect paperId={paper.id} status={paper.reading_status} />
        {paper.website_url && (
          <Button variant="outline" size="sm" asChild>
            <a href={paper.website_url} target="_blank" rel="noreferrer">
              <ExternalLink />
              官网
            </a>
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={handleDelete}
          disabled={deleting}
        >
          <Trash2 />
          {deleting ? "删除中…" : "删除"}
        </Button>
      </div>
    </div>
  );
}
