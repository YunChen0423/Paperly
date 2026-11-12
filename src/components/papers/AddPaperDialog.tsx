"use client";

import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePaperImports } from "./PaperImportProvider";

export function AddPaperDialog() {
  const { enqueue } = usePaperImports();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  function submit(inputs: (File | string)[]) {
    setError(null);
    for (const input of inputs) {
      if (typeof input === "string") {
        if (!/^https?:\/\//i.test(input)) { setError("请输入 HTTP 或 HTTPS 论文链接。"); return; }
      } else if (!input.name.toLowerCase().endsWith(".pdf") || input.size === 0 || input.size > 50 * 1024 * 1024) {
        setError("请选择非空的 PDF 文件，每个不超过 50 MB。"); return;
      }
    }
    enqueue(inputs);
    setOpen(false);
    setUrl("");
    setFiles([]);
    if (fileInput.current) fileInput.current.value = "";
  }

  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button><Plus />Add Paper</Button></DialogTrigger>
    <DialogContent className="min-w-0 max-w-[calc(100vw-2rem)] sm:max-w-lg [&>*]:min-w-0">
      <DialogHeader><DialogTitle>添加论文 · 支持批量 PDF</DialogTitle></DialogHeader>
      <Tabs defaultValue="url" className="min-w-0">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="url" className="min-w-0">粘贴链接</TabsTrigger>
          <TabsTrigger value="pdf" className="min-w-0">批量上传 PDF</TabsTrigger>
        </TabsList>
        <TabsContent value="url" className="min-w-0 space-y-3">
          <Label htmlFor="paper-url">论文链接</Label>
          <Input id="paper-url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://arxiv.org/abs/…" />
          <Button onClick={() => submit([url.trim()])} disabled={!url.trim()}>开始导入</Button>
        </TabsContent>
        <TabsContent value="pdf" className="min-w-0 space-y-3">
          <Label htmlFor="paper-file">PDF 文件（可多选）</Label>
          <Input ref={fileInput} id="paper-file" className="min-w-0 max-w-full" type="file" accept="application/pdf,.pdf" multiple onChange={(event) => { setFiles(Array.from(event.target.files ?? [])); setError(null); }} />
          {files.length > 0 && <p className="text-xs text-muted-foreground">已选择 {files.length} 个 PDF，每个不超过 50 MB</p>}
          <Button onClick={() => submit(files)} disabled={!files.length}>{files.length > 1 ? `导入 ${files.length} 个 PDF` : "导入 PDF"}</Button>
        </TabsContent>
      </Tabs>
      <p className="text-xs leading-relaxed text-muted-foreground">提交后将在资料库显示导入进度。你可以继续阅读、切换页面或添加其他论文；导入期间请保持此标签页打开。</p>
      {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
    </DialogContent>
  </Dialog>;
}
