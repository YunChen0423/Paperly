"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BookOpen, Download, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { loadReadingSession } from "@/lib/reading-session";
import {
  COMPANION_OPEN_EVENT,
  companionWasInstalled,
  sendCompanionCommand,
  setCompanionActive,
} from "@/lib/companion";

type ReadingSuggestion = { id: string; title: string; chineseTitle: string | null };
type ReadingTarget = { paperId: string; page: number; pageOffset: number };
const COMPANION_CONFIRM_TIMEOUT_MS = 3000;

export function FloatingReadingDock({ collapsed = false }: { collapsed?: boolean }) {
  const [active, setActive] = useState<boolean | null>(null);
  const [launching, setLaunching] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const launchController = useRef<AbortController | null>(null);
  const downloadController = useRef<AbortController | null>(null);

  const downloadInstaller = useCallback(async () => {
    if (downloadController.current) return;
    const controller = new AbortController();
    downloadController.current = controller;
    setDownloading(true);
    setError(null);
    try {
      const response = await fetch("/downloads/Paperly-Companion-macOS.zip", {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]),
      });
      if (!response.ok) throw new Error("download failed");
      const blob = await response.blob();
      controller.signal.throwIfAborted();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "Paperly-Companion-macOS.zip";
      document.body.appendChild(link);
      try {
        link.click();
      } finally {
        link.remove();
        // Give the browser time to consume the completed file before releasing it.
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    } catch {
      if (!controller.signal.aborted) setError("下载失败，请重试。");
    } finally {
      downloadController.current = null;
      setDownloading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let checking = false;
    const check = async () => {
      if (checking) return;
      checking = true;
      try {
        const response = await fetch("/api/companion/status", { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(2000)]), cache: "no-store" });
        const payload = response.ok ? await response.json() as { active: boolean } : null;
        if (!payload) {
          if (!controller.signal.aborted) setActive((current) => current ?? false);
          return;
        }
        if (!controller.signal.aborted) {
          setActive(payload.active);
          setCompanionActive(payload.active);
          if (payload.active) {
            setError(null);
            setSetupOpen(false);
          }
        }
      } catch {
        if (!controller.signal.aborted) setActive((current) => current ?? false);
      } finally {
        checking = false;
      }
    };
    void check();
    const interval = window.setInterval(() => void check(), 1000);
    window.addEventListener("focus", check);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener("focus", check);
    };
  }, []);

  const openNativeReader = useCallback(async (signal: AbortSignal) => {
    const session = loadReadingSession();
    let target: ReadingTarget | null = session
      ? { paperId: session.paperId, page: session.page, pageOffset: session.pageOffset }
      : null;
    if (!target) {
      const response = await fetch("/api/reading-suggestions", { signal });
      if (response.ok) {
        const payload = await response.json() as { suggestions: ReadingSuggestion[] };
        const suggestion = payload.suggestions[0];
        if (suggestion) target = { paperId: suggestion.id, page: 1, pageOffset: 0 };
      }
    }
    if (!target) throw new Error("先添加一篇论文，再打开桌面浮窗。");
    const readerUrl = new URL(`/floating-reader/${target.paperId}`, window.location.origin);
    readerUrl.searchParams.set("native", "1");
    readerUrl.searchParams.set("page", String(Math.max(1, target.page)));
    readerUrl.searchParams.set("offset", target.pageOffset.toFixed(3));
    const sessionRequest = new URL("/api/companion/session", window.location.origin);
    sessionRequest.searchParams.set("returnTo", `${readerUrl.pathname}${readerUrl.search}`);
    const response = await fetch(sessionRequest, { signal });
    if (!response.ok) throw new Error(response.status === 401 ? "请先登录，再打开桌面浮窗。" : "暂时无法打开桌面浮窗，请重试。");
    const payload = await response.json() as { url: string };
    signal.throwIfAborted();
    const bootstrapUrl = new URL(payload.url);
    // Only the ticket/path comes from the API; the browser knows the public
    // origin even when a reverse proxy rewrites the server's request URL.
    const publicBootstrap = new URL(`${bootstrapUrl.pathname}${bootstrapUrl.search}`, window.location.origin);
    // The permanent sidebar control is not the desktop bubble's location.
    // Let the app retain its own saved screen position.
    sendCompanionCommand("open", publicBootstrap.toString());
    console.info("[Paperly desktop] open command sent", { origin: publicBootstrap.origin });
  }, []);

  const waitForCompanion = useCallback(async (deadline: number, signal: AbortSignal) => {
    while (Date.now() < deadline) {
      await new Promise((resolve) => window.setTimeout(resolve, Math.min(500, Math.max(0, deadline - Date.now()))));
      if (signal.aborted || Date.now() >= deadline) return false;
      try {
        const response = await fetch("/api/companion/status", { cache: "no-store", signal });
        if (response.ok && ((await response.json()) as { active: boolean }).active) {
          setActive(true);
          setCompanionActive(true);
          setSetupOpen(false);
          return true;
        }
      } catch {
        // Keep polling until the short launch window expires.
      }
    }
    return false;
  }, []);

  const launch = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setLaunching(true);
    setError(null);
    setSetupOpen(false);
    const controller = new AbortController();
    launchController.current = controller;
    const deadline = Date.now() + COMPANION_CONFIRM_TIMEOUT_MS;
    const startedAt = performance.now();
    console.info("[Paperly desktop] launch started", { timeoutMs: COMPANION_CONFIRM_TIMEOUT_MS });
    const timer = window.setTimeout(() => {
      controller.abort();
      setLaunching(false);
      setSetupOpen(true);
    }, COMPANION_CONFIRM_TIMEOUT_MS);
    try {
      await openNativeReader(controller.signal);
      const confirmed = await waitForCompanion(deadline, controller.signal);
      console.info("[Paperly desktop] launch confirmation", { confirmed, elapsedMs: Math.round(performance.now() - startedAt) });
      if (!confirmed) {
        setSetupOpen(true);
      }
    } catch (reason) {
      console.info("[Paperly desktop] launch ended", { timedOut: controller.signal.aborted, elapsedMs: Math.round(performance.now() - startedAt) });
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : "暂时无法打开桌面浮窗，请重试。");
      }
      setSetupOpen(true);
    } finally {
      window.clearTimeout(timer);
      if (launchController.current === controller) launchController.current = null;
      busy.current = false;
      setLaunching(false);
    }
  }, [openNativeReader, waitForCompanion]);

  const startLaunch = useCallback(() => {
    setError(null);
    void launch();
  }, [launch]);

  useEffect(() => () => {
    launchController.current?.abort();
    downloadController.current?.abort();
  }, []);

  useEffect(() => {
    const open = () => {
      setError(null);
      if (active || companionWasInstalled()) startLaunch();
      else {
        setSetupOpen(true);
      }
    };
    window.addEventListener(COMPANION_OPEN_EVENT, open);
    return () => window.removeEventListener(COMPANION_OPEN_EVENT, open);
  }, [active, startLaunch]);

  // This entry is always available. Heartbeats may update diagnostics, but no
  // longer decide whether users are allowed to launch or restore the app.
  return <div className="relative print:hidden">
    <Dialog open={setupOpen} onOpenChange={(open) => {
      setSetupOpen(open);
      if (!open) {
        setError(null);
      }
    }}>
      <DialogContent className="max-w-[440px] gap-0 overflow-hidden p-0">
        <div className="border-b bg-gradient-to-br from-violet-50 to-white px-6 pb-5 pt-6">
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-violet-600 text-white shadow-sm">
            <BookOpen className="h-5 w-5" strokeWidth={2} />
          </div>
          <DialogHeader>
            <DialogTitle>安装 Paperly Desktop Reader</DialogTitle>
            <DialogDescription className="pt-1 leading-relaxed">
              让论文浮在其他应用上方，随时继续上次的阅读位置。当前提供 macOS 版本。
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="space-y-5 px-6 py-5">
          <ol className="space-y-4 text-sm">
            <li className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-violet-100 text-xs font-semibold text-violet-700">1</span>
              <div>
                <p className="font-medium">下载桌面工具</p>
                <p className="mt-0.5 text-muted-foreground">下载后解压 Paperly Companion。</p>
              </div>
            </li>
            <li className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-violet-100 text-xs font-semibold text-violet-700">2</span>
              <div>
                <p className="font-medium">拖到 Applications 并打开一次</p>
                <p className="mt-0.5 text-muted-foreground">测试版首次打开时，可在 Finder 中右键应用并选择“打开”。</p>
              </div>
            </li>
          </ol>

          <button
            type="button"
            disabled={downloading}
            aria-busy={downloading}
            onClick={() => void downloadInstaller()}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-violet-600 px-4 text-sm font-medium text-white transition-colors hover:bg-violet-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-70"
          >
            {downloading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {downloading ? "下载中…" : "下载 macOS 版"}
          </button>

          <div className="border-t pt-4">
            <p className="mb-3 text-xs text-muted-foreground">已经安装？点击打开阅读窗口。左上角的书本入口会始终保留。</p>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={launching}
              onClick={startLaunch}
            >
              {launching && <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />}
              {launching ? "正在检测桌面工具…" : "我已安装，打开桌面浮窗"}
            </Button>
            {error && <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-xs leading-relaxed text-red-700">{error}</p>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
    <Button
      variant="ghost"
      disabled={launching}
      className={`flex shrink-0 items-center justify-center gap-1.5 rounded-full border border-slate-200/90 bg-white font-medium text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-[background-color,border-color,color,box-shadow] duration-150 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 hover:shadow-[0_2px_4px_rgba(15,23,42,0.06)] active:bg-slate-100 active:shadow-none focus-visible:ring-slate-400 ${collapsed ? "h-8 w-8 p-0" : "h-7 px-2.5 py-0 text-xs"}`}
      aria-label={launching ? "正在打开 Desktop Reader" : "打开 Desktop Reader"}
      aria-busy={launching}
      data-tooltip="打开桌面浮窗 · 在其他应用上方继续阅读"
      onClick={() => {
        setError(null);
        if (active || companionWasInstalled()) startLaunch();
        else {
          setSetupOpen(true);
        }
      }}
    >{launching ? <LoaderCircle className="h-4 w-4 shrink-0 animate-spin" /> : <BookOpen className="h-4 w-4 shrink-0" strokeWidth={2} />}{!collapsed && <span>桌面浮窗</span>}</Button>
  </div>;
}
