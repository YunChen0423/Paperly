"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  deletePaperAction,
  generateChineseTitleAction,
} from "@/features/papers/paper-actions";
import type { Paper } from "@/types/paper";
import { ReadingStatusSelect } from "./ReadingStatus";

export function PaperHeader({ paper }: { paper: Paper }) {
  const router = useRouter();
  const [generating, setGenerating] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function handleGenerate() {
    setGenerating(true);
    try {
      await generateChineseTitleAction(paper.id);
    } catch (error) {
      console.error("生成中文标题失败", error);
    } finally {
      setGenerating(false);
    }
  }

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
          <p className="mt-1 select-text text-sm text-muted-foreground">{paper.chinese_title}</p>
        ) : (
          paper.title && (
            <Button
              variant="ghost"
              size="sm"
              className="mt-1"
              onClick={handleGenerate}
              disabled={generating}
            >
              <Sparkles />
              {generating ? "生成中…" : "AI 生成中文标题（1 次调用）"}
            </Button>
          )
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
