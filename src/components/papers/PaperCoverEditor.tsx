"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import type { Paper } from "@/types/paper";
import { PaperThumbnail } from "./PaperThumbnail";
import { resetPaperCoverAction, uploadPaperCoverAction } from "@/features/papers/set-paper-cover-action";

export function PaperCoverEditor({ paper }: { paper: Paper }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file?: File) {
    if (!file) return;
    setBusy(true); setError(null); setOpen(false);
    try {
      const data = new FormData(); data.set("file", file);
      await uploadPaperCoverAction(paper.id, data);
      router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "上传失败"); }
    finally { setBusy(false); if (inputRef.current) inputRef.current.value = ""; }
  }

  async function restore() {
    setBusy(true); setError(null); setOpen(false);
    try { await resetPaperCoverAction(paper.id); router.refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "恢复失败"); }
    finally { setBusy(false); }
  }

  return <div className="group relative">
    <PaperThumbnail key={String(paper.ai_values.__thumbnail_url || "automatic")} paper={paper} />
    <button type="button" disabled={busy} onClick={() => setOpen(value => !value)} aria-label="编辑封面图" data-tooltip="编辑封面图" className="absolute right-2 top-2 rounded-md border bg-background/95 p-1.5 text-muted-foreground opacity-0 shadow-sm hover:text-foreground group-hover:opacity-100 focus:opacity-100"><Pencil className="h-3.5 w-3.5" /></button>
    {open && <div className="absolute right-2 top-10 z-20 min-w-36 rounded-md border bg-background p-1 shadow-lg">
      <button type="button" className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-muted" onClick={() => { window.dispatchEvent(new CustomEvent("paperly:select-cover", { detail: { paperId: paper.id } })); setOpen(false); }}>在 PDF 框选</button>
      <button type="button" className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-muted" onClick={() => inputRef.current?.click()}>本地上传图片</button>
      <button type="button" className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-muted" onClick={() => void restore()}>复原初始图片</button>
    </div>}
    <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={event => void upload(event.target.files?.[0])} />
    {busy && <p role="status" className="text-xs text-muted-foreground">封面处理中…</p>}
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </div>;
}
