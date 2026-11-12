"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { FileText, LoaderCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ImportResult } from "@/features/papers/import-paper";

type Job = {
  key: string; input: File | string; name: string;
  state: "queued" | "running" | "done" | "error";
  stage: string; uploadPercent: number | null;
  result?: ImportResult; error?: string;
};
type ImportContext = {
  jobs: Job[]; enqueue: (inputs: (File | string)[]) => void;
  retry: (key: string) => void; dismiss: (key: string) => void;
};
const Context = createContext<ImportContext | null>(null);
export function usePaperImports() {
  const context = useContext(Context);
  if (!context) throw new Error("PaperImportProvider missing");
  return context;
}

export function PaperImportProvider({ children }: { children: React.ReactNode }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const pending = useRef<Job[]>([]);
  const requests = useRef(new Map<string, XMLHttpRequest>());
  const router = useRouter();
  const pathname = usePathname();
  const patch = useCallback((key: string, update: Partial<Job>) => {
    setJobs((current) => current.map((job) => job.key === key ? { ...job, ...update } : job));
  }, []);

  const pump = useCallback(function processQueue() {
    while (requests.current.size < 1 && pending.current.length) {
      const job = pending.current.shift()!;
      const xhr = new XMLHttpRequest();
      requests.current.set(job.key, xhr);
      patch(job.key, { state: "running", stage: typeof job.input === "string" ? "获取论文" : "上传文件" });
      let offset = 0;
      let terminal = false;
      let settled = false;
      const fail = (message: string) => {
        terminal = true;
        patch(job.key, { state: "error", error: message, stage: "导入未完成" });
      };
      const receive = () => {
        if (xhr.status !== 200) return;
        const text = xhr.responseText;
        let end: number;
        while ((end = text.indexOf("\n", offset)) !== -1) {
          const line = text.slice(offset, end);
          offset = end + 1;
          if (!line || terminal) continue;
          try {
            const event = JSON.parse(line) as { type: string; stage?: string; result?: ImportResult; message?: string };
            if (event.type === "stage") patch(job.key, { stage: event.stage, uploadPercent: null });
            if (event.type === "error") fail(event.message || "导入失败，请重试。");
            if (event.type === "done" && event.result) {
              terminal = true;
              patch(job.key, { state: "done", stage: event.result.duplicate ? "库中已有，已跳过" : "导入完成", result: event.result });
              router.refresh();
            }
          } catch { fail("无法读取导入结果，请先检查资料库后重试。"); }
        }
      };
      const finish = () => {
        if (settled) return;
        settled = true;
        requests.current.delete(job.key);
        processQueue();
      };
      xhr.open("POST", "/api/papers/import");
      xhr.timeout = 180000;
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) patch(job.key, {
          uploadPercent: Math.round(event.loaded / event.total * 100),
          stage: event.loaded === event.total ? "上传完成，等待解析" : "上传文件",
        });
      };
      xhr.onprogress = receive;
      xhr.onload = () => {
        receive();
        if (!terminal) {
          let message = xhr.status === 401 || xhr.status === 403
            ? "登录已过期或没有导入权限，请重新登录。"
            : xhr.status === 413 ? "文件太大，单个 PDF 不能超过 50 MB。" : "连接中断，请先检查资料库是否已导入，再重试。";
          try { message = (JSON.parse(xhr.responseText) as { error?: string }).error || message; } catch { /* Do not show proxy HTML as an error. */ }
          fail(message);
        }
        finish();
      };
      xhr.onerror = () => { fail("网络连接失败，请检查网络后重试。"); finish(); };
      xhr.ontimeout = () => { fail("处理时间较长，连接已超时。请先检查资料库是否已导入，再重试。"); finish(); };
      xhr.onabort = finish;
      const form = new FormData();
      if (typeof job.input === "string") form.set("url", job.input);
      else form.set("file", job.input);
      xhr.send(form);
    }
  }, [patch, router]);

  const enqueue = useCallback((inputs: (File | string)[]) => {
    const next: Job[] = inputs.map((input) => ({
      key: crypto.randomUUID(), input, name: typeof input === "string" ? input : input.name,
      state: "queued", stage: "等待导入", uploadPercent: null,
    }));
    pending.current.push(...next);
    setJobs((current) => [...next, ...current]);
    pump();
  }, [pump]);

  useEffect(() => {
    if (pathname !== "/login") return;
    pending.current = [];
    for (const xhr of requests.current.values()) xhr.abort();
    requests.current.clear();
    queueMicrotask(() => setJobs([]));
  }, [pathname]);
  useEffect(() => {
    const currentRequests = requests.current;
    return () => {
      pending.current = [];
      for (const xhr of currentRequests.values()) xhr.abort();
      currentRequests.clear();
    };
  }, []);

  const activeCount = jobs.filter((job) => job.state === "queued" || job.state === "running").length;
  return <Context.Provider value={{ jobs, enqueue,
    retry: (key) => {
      const job = jobs.find((item) => item.key === key);
      if (job?.state === "error") {
        setJobs((current) => current.filter((item) => item.key !== key));
        enqueue([job.input]);
      }
    },
    dismiss: (key) => setJobs((current) => current.filter((job) => job.key !== key || job.state === "running" || job.state === "queued")),
  }}>
    {children}
    {activeCount > 0 && pathname !== "/library" && !pathname.startsWith("/auth/") && pathname !== "/login" && <Link href="/library" className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-xl border bg-background px-4 py-3 text-sm shadow-lg"><LoaderCircle className="h-4 w-4 animate-spin" />正在导入 {activeCount} 篇论文 · 查看进度</Link>}
  </Context.Provider>;
}

export function PaperImportCards() {
  const { jobs, retry, dismiss } = usePaperImports();
  if (!jobs.length) return null;
  return <section aria-label="论文导入进度" className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3">
    {jobs.map((job) => {
      const busy = job.state === "queued" || job.state === "running";
      return <article key={job.key} className="min-w-0 rounded-xl border bg-background p-4 shadow-sm">
        <div className="flex items-start gap-2">
          <FileText className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
          <h2 className="min-w-0 flex-1 break-words text-sm font-medium [overflow-wrap:anywhere]">{job.result?.duplicate?.title || job.name}</h2>
          {!busy && <button type="button" aria-label="移除导入提示" onClick={() => dismiss(job.key)} className="rounded p-1 text-muted-foreground hover:bg-muted"><X className="h-4 w-4" /></button>}
        </div>
        <p role="status" className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">{busy && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}{job.stage}{busy && job.uploadPercent !== null && ` · ${job.uploadPercent}%`}</p>
        {busy && <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={job.stage} aria-valuenow={job.uploadPercent ?? undefined} aria-valuemin={0} aria-valuemax={100}>
          <div className={`h-full rounded-full bg-primary/70 ${job.uploadPercent === null ? "w-full animate-pulse" : ""}`} style={job.uploadPercent === null ? undefined : { width: `${job.uploadPercent}%` }} />
        </div>}
        {job.error && <p role="alert" className="mt-2 break-words text-xs text-destructive [overflow-wrap:anywhere]">{job.error}</p>}
        {job.result?.warning && <p className="mt-2 text-xs text-amber-700">{job.result.warning}，可在详情页补充。</p>}
        {job.result?.duplicate && <p className="mt-2 text-xs text-muted-foreground">添加于 {new Date(job.result.duplicate.addedAt).toLocaleString("zh-CN")}</p>}
        <div className="mt-3 flex gap-3">
          {job.state === "error" && <Button variant="outline" size="sm" onClick={() => retry(job.key)}>重试</Button>}
          {job.result && <Link className="text-xs font-medium text-primary hover:underline" href={`/papers/${job.result.id}`}>{job.result.duplicate ? "查看已有论文" : "打开论文"}</Link>}
        </div>
      </article>;
    })}
  </section>;
}
