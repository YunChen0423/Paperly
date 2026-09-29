"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { addPaperFromPdf, addPaperFromUrl } from "@/features/papers/paper-actions";

export function AddPaperDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [resultMessage, setResultMessage] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<{ id: string; title: string; addedAt: string }[]>([]);
  const [duplicateDialogOpen, setDuplicateDialogOpen] = useState(false);
  const [useAi, setUseAi] = useState(true);

  async function submitUrl() {
    if (!url.trim()) return;
    setPending(true);
    setError(null);
    setDuplicates([]);
    try {
      const form = new FormData();
      form.set("url", url.trim());
      form.set("useAi", String(useAi));
      const { id, warning, duplicate: existing } = await addPaperFromUrl(form);
      if (existing) {
        setDuplicates([{ id, ...existing }]);
        setDuplicateDialogOpen(true);
        return;
      }
      setOpen(false);
      setUrl("");
      router.push(`/papers/${id}${warning ? "?importWarning=1" : ""}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "导入失败");
    } finally {
      setPending(false);
    }
  }

  async function submitPdf() {
    if (files.length === 0) return;
    setPending(true);
    setError(null);
    setResultMessage(null);
    setDuplicates([]);
    setProgress(0);
    const selected = [...files];
    const successes: { id: string; warning?: string }[] = [];
    const duplicates: { id: string; title: string; addedAt: string }[] = [];
    const failed: { file: File; message: string }[] = [];
    try {
      let nextIndex = 0;
      let completed = 0;
      async function uploadWorker() {
        while (nextIndex < selected.length) {
          const current = selected[nextIndex++];
          const form = new FormData();
          form.set("file", current);
          form.set("useAi", String(useAi));
          try {
            const result = await addPaperFromPdf(form);
            if (result.duplicate) duplicates.push({ id: result.id, ...result.duplicate });
            else successes.push(result);
          } catch (err) {
            failed.push({
              file: current,
              message: err instanceof Error ? err.message : "导入失败",
            });
          } finally {
            setProgress(++completed);
          }
        }
      }
      await Promise.all(
        Array.from({ length: Math.min(2, selected.length) }, () => uploadWorker()),
      );

      if (fileInputRef.current) fileInputRef.current.value = "";
      setFiles(failed.map(({ file }) => file));
      if (successes.length > 0) router.refresh();
      if (duplicates.length > 0) {
        setDuplicates(duplicates);
        setDuplicateDialogOpen(true);
      }
      if (failed.length > 0) {
        setError(
          `已导入 ${successes.length} 个，失败 ${failed.length} 个：${failed
            .map(({ file, message }) => `${file.name}（${message}）`)
            .join("；")}`,
        );
      } else if (selected.length === 1 && successes.length === 1) {
        setOpen(false);
        const { id, warning } = successes[0];
        router.push(`/papers/${id}${warning ? "?importWarning=1" : ""}`);
      } else {
        setResultMessage(`已成功导入 ${successes.length} 篇；库中已有 ${duplicates.length} 篇，已跳过。`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "批量导入失败");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
    <Dialog open={open} onOpenChange={(nextOpen) => {
      if (nextOpen) setUseAi(true);
      setOpen(nextOpen);
    }}>
      <DialogTrigger asChild>
        <Button>
          <Plus />
          Add Paper
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>添加论文 · 支持批量 PDF</DialogTitle>
        </DialogHeader>

        <Tabs defaultValue="url">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="url">粘贴链接</TabsTrigger>
            <TabsTrigger value="pdf">批量上传 PDF</TabsTrigger>
          </TabsList>

          <TabsContent value="url" className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="paper-url">论文链接</Label>
              <Input
                id="paper-url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://arxiv.org/abs/…"
              />
            </div>
            <Button onClick={submitUrl} disabled={pending || !url.trim()}>
              {pending ? "导入中…" : "导入"}
            </Button>
          </TabsContent>

          <TabsContent value="pdf" className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="paper-file">PDF 文件（可多选）</Label>
              <p className="text-xs text-muted-foreground">一次可选择多篇论文；导入时会显示进度，并提示重复或失败的文件。</p>
              <Input
                id="paper-file"
                ref={fileInputRef}
                type="file"
                accept="application/pdf"
                multiple
                onChange={(event) => {
                  setFiles(Array.from(event.target.files ?? []));
                  setError(null);
                  setResultMessage(null);
                }}
              />
              {files.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  已选择 {files.length} 个 PDF（每个不超过 50 MB）
                </p>
              )}
            </div>
            <Button onClick={submitPdf} disabled={pending || files.length === 0}>
              {pending
                ? `导入中 ${progress}/${files.length}…`
                : files.length > 1
                  ? `导入 ${files.length} 个 PDF`
                  : "导入 PDF"}
            </Button>
          </TabsContent>
        </Tabs>

        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={useAi} onChange={(event) => setUseAi(event.target.checked)} className="mt-1 accent-primary" />
          <span>仅在规则识别仍有缺失时使用 AI 兜底（会消耗 API 额度）</span>
        </label>
        <p className="text-xs text-muted-foreground">
          默认先按规则识别；仍有缺失时才调用 AI 补全。取消勾选则只使用规则，不消耗 AI 额度。
        </p>
        {duplicates.length > 0 && (
          <div role="status" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            库里已有 {duplicates.length} 篇论文，本次未重复导入。
            <Button type="button" variant="link" size="sm" className="h-auto px-1 text-amber-900 underline" onClick={() => setDuplicateDialogOpen(true)}>
              查看全部及添加时间
            </Button>
          </div>
        )}
        {resultMessage && <p role="status" className="text-sm text-green-700">{resultMessage}</p>}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </DialogContent>
    </Dialog>
    <Dialog open={duplicateDialogOpen} onOpenChange={setDuplicateDialogOpen}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>库中已有 {duplicates.length} 篇论文</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">以下论文已跳过导入；点击标题可查看原记录。</p>
        <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
          {duplicates.map((paper, index) => (
            <div key={`${paper.id}-${index}`} className="rounded-md border p-3 text-sm">
              <Link href={`/papers/${paper.id}`} className="font-medium text-foreground hover:underline" onClick={() => { setDuplicateDialogOpen(false); setOpen(false); }}>
                {paper.title}
              </Link>
              <p className="mt-1 text-xs text-muted-foreground">添加时间：{new Date(paper.addedAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}</p>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
    </>
  );
}
