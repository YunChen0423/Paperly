"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Trash2 } from "lucide-react";
import { ActionError } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import {
  deletePaperAction,
} from "@/features/papers/paper-actions";
import type { Paper } from "@/types/paper";
import { ReadingStatusSelect } from "./ReadingStatus";

export function PaperHeader({ paper }: { paper: Paper }) {
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleDelete(requireConfirmation = true) {
    if (requireConfirmation) {
      const confirmed = window.confirm(
        "确定删除这篇论文？相关 Highlight 会被删除，Knowledge Card 保留但失去来源链接。",
      );
      if (!confirmed) return;
    }

    setDeleteError(null);
    setDeleting(true);
    try {
      await deletePaperAction(paper.id);
      router.push("/library");
    } catch (error) {
      console.error("删除论文失败", error);
      setDeleteError("论文没有删除，相关数据保持不变。请检查网络连接后重试。");
    } finally {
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
          </div>
        ) : (
          paper.title && <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
            信息将在后台自动补全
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
          onClick={() => void handleDelete()}
          disabled={deleting}
        >
          <Trash2 />
          {deleting ? "删除中…" : "删除"}
        </Button>
      </div>
      {deleteError ? (
        <div className="w-full">
          <ActionError message={deleteError} retrying={deleting} onRetry={() => void handleDelete(false)} />
        </div>
      ) : null}
    </div>
  );
}
