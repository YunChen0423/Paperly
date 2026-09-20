"use client";

import { useRef, useState } from "react";
import { RichTextEditor } from "@/components/ui/RichTextEditor";
import { updatePaperAction } from "@/features/papers/paper-actions";

export function MyNotesEditor({
  paperId,
  notes,
}: {
  paperId: string;
  notes: string | null;
}) {
  const [value, setValue] = useState(notes ?? "");
  const valueRef = useRef(notes ?? "");
  const savedValueRef = useRef(notes ?? "");
  const savingRef = useRef(false);
  const saveAgainRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const draft = valueRef.current;
    if (savingRef.current) { saveAgainRef.current = true; return; }
    if (draft === savedValueRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    let succeeded = false;
    try {
      await updatePaperAction(paperId, { my_notes: draft });
      savedValueRef.current = draft;
      succeeded = true;
    } catch (error) {
      setError(error instanceof Error ? error.message : "自动保存失败，请重试");
    } finally {
      savingRef.current = false;
      setSaving(false);
      if (succeeded && saveAgainRef.current) {
        saveAgainRef.current = false;
        void save();
      }
    }
  }

  return (
    <div className="space-y-2">
      <RichTextEditor
        value={value}
        onChange={(next) => {
          valueRef.current = next;
          setValue(next);
          setError(null);
        }}
        onBlur={() => void save()}
        placeholder="整篇论文的自由笔记…"
      />
      {saving && <p role="status" className="text-xs text-muted-foreground">保存中…</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
