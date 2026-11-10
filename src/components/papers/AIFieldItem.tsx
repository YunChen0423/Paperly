"use client";

import { useState } from "react";
import { Pencil, RefreshCw, Sparkles } from "lucide-react";
import { ActionError } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { RichTextEditor } from "@/components/ui/RichTextEditor";
import {
  editFieldValueAction,
  runFieldAction,
} from "@/features/ai-fields/ai-field-actions";
import type { FieldDefinition } from "@/types/ai-field";
import { AIRecordMarkdown } from "./AIRecordMarkdown";
import { AI_NOTE_LIMIT, limitAiNote } from "@/lib/ai/ai-note-format";
import { richTextPlainText } from "@/lib/rich-text";
import { beginAiActivity } from "@/lib/ai-activity";

function valueToText(value: string | string[] | undefined): string {
  if (value === undefined) return "";
  return Array.isArray(value) ? value.join("\n") : value;
}

export function AIFieldItem({
  paperId,
  field,
  value,
}: {
  paperId: string;
  field: FieldDefinition;
  value: string | string[] | undefined;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(valueToText(value));
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  async function regenerate() {
    setRunError(null);
    setRunning(true);
    const endActivity = beginAiActivity(`生成「${field.name}」`);
    try {
      await runFieldAction(paperId, field.id);
    } catch (error) {
      console.error("字段生成失败", error);
      setRunError(`「${field.name}」没有生成，请检查网络连接后重试。`);
    } finally {
      endActivity();
      setRunning(false);
    }
  }

  async function save(nextDraft = draft) {
    if (saving) return;
    if (nextDraft === valueToText(value)) { setEditing(false); return; }
    setSaving(true);
    setSaveError(null);
    try {
      await editFieldValueAction(paperId, field.id, limitAiNote(nextDraft));
      setEditing(false);
    } catch (error) {
      console.error("保存字段内容失败", error);
      setSaveError(`「${field.name}」没有保存。你的输入仍然保留，请重试。`);
    } finally {
      setSaving(false);
    }
  }

  const isEmpty =
    value === undefined ||
    (Array.isArray(value) ? value.length === 0 : richTextPlainText(value).trim() === "");
  const displayed = value === undefined ? "" : value;

  return (
    <section className="py-2.5">
      <div className="group min-w-0">
        <div className="flex items-center justify-between gap-1">
          <h3 className="min-w-0 flex-1 text-xs font-medium text-muted-foreground">{field.name}</h3>
          <div className="flex shrink-0 gap-0.5">
          <Button
            variant="outline"
              size="icon"
              className="h-7 w-7 border-primary/30 text-primary hover:bg-primary/10 hover:text-primary"
            onClick={regenerate}
            disabled={running}
            aria-label={isEmpty ? `生成 ${field.name}（1 次 AI 调用）` : `重新生成 ${field.name}（1 次 AI 调用）`}
            data-tooltip={isEmpty ? `生成 ${field.name}（1 次 AI 调用）` : `重新生成 ${field.name}（1 次 AI 调用）`}
          >
            {isEmpty ? <Sparkles className={running ? "animate-pulse" : ""} /> : <RefreshCw className={running ? "animate-spin" : ""} />}
          </Button>
          {!editing && (
            <Button
              variant="ghost"
            size="icon"
            className="h-7 w-7 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
              onClick={() => {
                setDraft(valueToText(value));
                setEditing(true);
              }}
              aria-label={`编辑 ${field.name}`}
              data-tooltip="编辑"
            >
              <Pencil />
            </Button>
          )}
          </div>
        </div>
        {!editing && <div className="mt-1">{isEmpty ? <span className="text-sm text-muted-foreground">尚未生成</span> : <AIRecordMarkdown text={Array.isArray(displayed) ? displayed.map((item) => `- ${item}`).join("\n") : displayed} />}</div>}
        <ActionError message={runError} retrying={running} onRetry={() => void regenerate()} />

        {editing && <div className="pt-1.5">
          <div className="space-y-2">
            <RichTextEditor value={draft} onChange={(next) => { setDraft(next); setSaveError(null); }} onBlur={next => void save(next)} maxCharacters={AI_NOTE_LIMIT} placeholder={`编辑${field.name}`} />
            {saving && <span role="status" className="text-xs text-muted-foreground">保存中…</span>}
            <ActionError message={saveError} retrying={saving} onRetry={() => void save()} />
          </div>
        </div>}
      </div>
    </section>
  );
}
