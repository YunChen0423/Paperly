"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { runMissingFieldsAction } from "@/features/ai-fields/ai-field-actions";
import { AIFieldItem } from "./AIFieldItem";
import type { Paper } from "@/types/paper";
import type { FieldDefinition } from "@/types/ai-field";
import { richTextPlainText } from "@/lib/rich-text";
import { beginAiActivity } from "@/lib/ai-activity";

export function AIFieldList({
  paper,
  fields,
}: {
  paper: Paper;
  fields: FieldDefinition[];
}) {
  const router = useRouter();
  const [generating, setGenerating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const missingCount = fields.filter(field => {
    const value = paper.ai_values[field.id];
    return field.enabled && (!value || (typeof value === "string" ? !richTextPlainText(value).trim() : value.length === 0));
  }).length;

  async function generateMissing() {
    setGenerating(true);
    setMessage(null);
    const endActivity = beginAiActivity("生成论文核心内容");
    try {
      const result = await runMissingFieldsAction(paper.id);
      setMessage(result.total === 0 ? "核心内容均已有笔记；可点各项旁的图标单独重新生成。" : result.failed.length ? `已生成 ${result.generated}/${result.total} 项；未完成：${result.failed.join("、")}。` : `已生成 ${result.generated} 项核心内容。`);
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "生成失败，请稍后重试。");
    } finally {
      endActivity();
      setGenerating(false);
    }
  }

  return (
    <div className="space-y-2">
      {missingCount > 0 && <div className="flex justify-end"><button type="button" onClick={() => void generateMissing()} disabled={generating} data-tooltip={`生成 ${missingCount} 项空白核心内容（${missingCount} 次 AI 调用）`} className="inline-flex items-center gap-1.5 rounded-md border border-primary/30 px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-primary/10 disabled:opacity-50"><Sparkles className={generating ? "h-3.5 w-3.5 animate-pulse" : "h-3.5 w-3.5"} />生成缺失内容</button></div>}
      {generating && <p role="status" className="text-xs text-muted-foreground">正在生成 {missingCount} 项空白核心内容，完成后会自动显示…</p>}
      {message && <p role="status" className="text-xs text-muted-foreground">{message}</p>}

      {fields.map((field) => (
        <AIFieldItem
          key={field.id}
          paperId={paper.id}
          field={field}
          value={paper.ai_values[field.id]}
        />
      ))}
    </div>
  );
}
