"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ExternalLink, FileUp, Link2, LoaderCircle, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { attachPdfFromUrlAction, retryPaperPdfDiscoveryAction } from "@/features/papers/paper-actions";
import type { Paper } from "@/types/paper";

function conciseReason(reason: string): string {
  if (/HTTP 403/i.test(reason)) return "出版商阻止了服务器下载（HTTP 403），其他公开版本也暂时无法读取。";
  if (/连接超时/.test(reason)) return "出版商页面连接超时，其他公开版本也暂时无法读取。";
  if (/候选全文/.test(reason)) return "原网址无法直接读取，找到的公开版本也没有通过 PDF 与标题校验。";
  return reason;
}

export function MissingPdfState({ paper }: { paper: Paper }) {
  const router = useRouter();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [urlOpen, setUrlOpen] = useState(false);
  const [candidateUrl, setCandidateUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState<"upload" | "url" | "search" | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fullReason = typeof paper.ai_values.__pdf_import_reason === "string"
    ? paper.ai_values.__pdf_import_reason
    : "已识别论文信息，但原网页没有提供 Paperly 可直接读取的 PDF。常见原因是正文需要登录或机构权限，或者出版商阻止服务器下载。";
  const reason = conciseReason(fullReason);

  async function upload() {
    if (!file) return;
    setPending("upload");
    setError(null);
    setMessage(null);
    setUploadProgress(0);
    try {
      await new Promise<void>((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open("POST", `/api/papers/${paper.id}/pdf`);
        request.setRequestHeader("Content-Type", "application/pdf");
        request.timeout = 5 * 60_000;
        request.upload.onprogress = (event) => {
          if (event.lengthComputable) setUploadProgress(Math.round((event.loaded / event.total) * 100));
        };
        request.onerror = () => reject(new Error("上传连接中断，请检查网络后重试"));
        request.ontimeout = () => reject(new Error("上传超时，请检查网络后重试"));
        request.onabort = () => reject(new Error("上传已取消"));
        request.onload = () => {
          let payload: { error?: string } = {};
          try { payload = JSON.parse(request.responseText) as { error?: string }; } catch { /* 使用下面的通用错误。 */ }
          if (request.status >= 200 && request.status < 300) resolve();
          else reject(new Error(payload.error || `PDF 上传失败（HTTP ${request.status}）`));
        };
        request.send(file);
      });
      setMessage("PDF 已附加到当前论文，正在打开阅读器…");
      setUploadOpen(false);
      router.refresh();
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "PDF 上传失败");
    } finally {
      setPending(null);
      setUploadProgress(null);
    }
  }

  async function searchAgain() {
    setPending("search");
    setError(null);
    setMessage(null);
    try {
      const result = await retryPaperPdfDiscoveryAction(paper.id);
      if (result.found) {
        setMessage(result.message);
        router.refresh();
      } else {
        setError(result.message);
      }
    } catch (searchError) {
      setError(searchError instanceof Error ? searchError.message : "查找公开版本失败");
    } finally {
      setPending(null);
    }
  }

  async function tryNewUrl() {
    if (!candidateUrl.trim()) return;
    setPending("url");
    setError(null);
    setMessage(null);
    try {
      const form = new FormData();
      form.set("url", candidateUrl.trim());
      const result = await attachPdfFromUrlAction(paper.id, form);
      setMessage(result.message);
      setUrlOpen(false);
      router.refresh();
    } catch (urlError) {
      setError(urlError instanceof Error ? urlError.message : "无法从这个网址读取 PDF");
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex h-full items-center justify-center overflow-y-auto p-8">
      <div className="flex w-full max-w-2xl items-start gap-3.5">
        <div className="rounded-full bg-amber-100/80 p-2 text-amber-700">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">暂时无法读取这篇论文的 PDF</h2>
          <p className="mt-1.5 text-sm leading-6 text-muted-foreground" data-tooltip={fullReason}>{reason}</p>
          {paper.website_url && (
            <a className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-primary hover:underline" href={paper.website_url} target="_blank" rel="noreferrer">
              查看原论文网页 <ExternalLink className="h-3 w-3" />
            </a>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" disabled={pending !== null} onClick={() => {
              setFile(null);
              setError(null);
              setUploadOpen(true);
            }}>
              <FileUp /> 上传 PDF
            </Button>
            <Button size="sm" variant="outline" disabled={pending !== null} onClick={() => {
              setCandidateUrl("");
              setError(null);
              setUrlOpen(true);
            }}>
              <Link2 /> 输入新网址
            </Button>
            <span aria-hidden="true" className="mx-1 hidden h-5 w-px bg-border sm:block" />
            <Button size="sm" variant="ghost" className="text-muted-foreground" disabled={pending !== null || !paper.website_url} onClick={() => void searchAgain()}>
              {pending === "search" ? <LoaderCircle className="animate-spin" /> : <Search />}
              {pending === "search" ? "正在寻找…" : "再试一次"}
            </Button>
          </div>
          {message && <p role="status" className="mt-3 text-sm text-green-700">{message}</p>}
          {!uploadOpen && !urlOpen && error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
        </div>
      </div>

      <Dialog open={uploadOpen} onOpenChange={(open) => {
        if (pending !== "upload") setUploadOpen(open);
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>上传 PDF 到这篇论文</DialogTitle>
            <DialogDescription>文件会附加到当前论文，不会新建重复记录。仅支持不超过 50 MB 的 PDF。</DialogDescription>
          </DialogHeader>
          <Input
            type="file"
            accept="application/pdf,.pdf"
            disabled={pending === "upload"}
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setError(null);
              setMessage(null);
            }}
          />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button variant="outline" disabled={pending === "upload"} onClick={() => setUploadOpen(false)}>取消</Button>
            <Button disabled={!file || pending === "upload"} onClick={() => void upload()}>
              {pending === "upload" ? <LoaderCircle className="animate-spin" /> : <FileUp />}
              {pending === "upload" ? `上传中${uploadProgress === null ? "…" : ` ${uploadProgress}%`}` : "上传"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={urlOpen} onOpenChange={(open) => {
        if (pending !== "url") setUrlOpen(open);
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>尝试新的论文网址</DialogTitle>
            <DialogDescription>可填写论文页面、作者版本或 PDF 直链。验证成功后会附加到当前论文；失败不会修改现有信息。</DialogDescription>
          </DialogHeader>
          <Input
            type="url"
            inputMode="url"
            autoFocus
            placeholder="https://example.com/paper.pdf"
            value={candidateUrl}
            disabled={pending === "url"}
            onChange={(event) => {
              setCandidateUrl(event.target.value);
              setError(null);
              setMessage(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && candidateUrl.trim() && pending !== "url") void tryNewUrl();
            }}
          />
          <p className="text-xs text-muted-foreground">系统会检查文件是否为有效 PDF，并核对标题是否与当前论文匹配。</p>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button variant="outline" disabled={pending === "url"} onClick={() => setUrlOpen(false)}>取消</Button>
            <Button disabled={!candidateUrl.trim() || pending === "url"} onClick={() => void tryNewUrl()}>
              {pending === "url" ? <LoaderCircle className="animate-spin" /> : <Link2 />}
              {pending === "url" ? "正在验证…" : "尝试读取"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
