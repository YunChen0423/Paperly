"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BookOpen, CheckCircle2, Download, LoaderCircle } from "lucide-react";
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

export function FloatingReadingDock() {
  const [active, setActive] = useState<boolean | null>(null);
  const [launching, setLaunching] = useState(false);
  const [checkingInstallation, setCheckingInstallation] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const launcherRef = useRef<HTMLButtonElement | null>(null);
  const launcherAnchor = useRef<{ x: number; y: number } | null>(null);
  const launchTimer = useRef<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const check = async () => {
      try {
        const response = await fetch("/api/companion/status", { signal: controller.signal, cache: "no-store" });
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

  const openNativeReader = useCallback(async () => {
    const session = loadReadingSession();
    let target: ReadingTarget | null = session
      ? { paperId: session.paperId, page: session.page, pageOffset: session.pageOffset }
      : null;
    if (!target) {
      const response = await fetch("/api/reading-suggestions");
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
    const response = await fetch(sessionRequest);
    if (!response.ok) throw new Error(response.status === 401 ? "请先登录，再打开桌面浮窗。" : "暂时无法打开桌面浮窗，请重试。");
    const payload = await response.json() as { url: string };
    const bounds = launcherRef.current?.getBoundingClientRect();
    const browserTopInset = Math.max(0, window.outerHeight - window.innerHeight);
    const anchor = launcherAnchor.current ?? (bounds ? {
      x: window.screenX + bounds.left + bounds.width / 2,
      y: window.screenY + browserTopInset + bounds.top + bounds.height / 2,
    } : undefined);
    const bootstrapUrl = new URL(payload.url);
    // Only the ticket/path comes from the API; the browser knows the public
    // origin even when a reverse proxy rewrites the server's request URL.
    const publicBootstrap = new URL(`${bootstrapUrl.pathname}${bootstrapUrl.search}`, window.location.origin);
    sendCompanionCommand("open", publicBootstrap.toString(), anchor);
  }, []);

  const waitForCompanion = useCallback(async (timeoutMs: number) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await new Promise((resolve) => window.setTimeout(resolve, 500));
      try {
        const response = await fetch("/api/companion/status", { cache: "no-store", signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())) });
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

  const launch = useCallback(async (showSetupOnFailure = false) => {
    if (busy.current) return;
    busy.current = true;
    setLaunching(true);
    setError(null);
    try {
      await openNativeReader();
      const confirmed = await waitForCompanion(COMPANION_CONFIRM_TIMEOUT_MS);
      if (!confirmed) {
        setError("暂未确认桌面连接。如果浮窗已经打开，可以关闭此提示继续阅读；尚未安装时请下载安装。");
        setSetupOpen(true);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "暂时无法打开桌面浮窗，请重试。");
      if (showSetupOnFailure) {
        setSetupOpen(true);
      }
    } finally {
      busy.current = false;
      setLaunching(false);
      setCheckingInstallation(false);
    }
  }, [openNativeReader, waitForCompanion]);

  const startLaunch = useCallback((showSetupOnFailure: boolean) => {
    setError(null);
    setSetupOpen(true);
    setCheckingInstallation(true);
    if (launchTimer.current !== null) window.clearTimeout(launchTimer.current);
    // Let Paperly's own progress dialog paint before macOS handles the custom
    // scheme. An uninstalled protocol handler can still show a system dialog,
    // but it no longer appears before any Paperly feedback.
    launchTimer.current = window.setTimeout(() => {
      launchTimer.current = null;
      void launch(showSetupOnFailure);
    }, 180);
  }, [launch]);

  useEffect(() => () => {
    if (launchTimer.current !== null) window.clearTimeout(launchTimer.current);
  }, []);

  useEffect(() => {
    const open = () => {
      setError(null);
      if (companionWasInstalled()) startLaunch(true);
      else {
        setCheckingInstallation(false);
        setSetupOpen(true);
      }
    };
    window.addEventListener(COMPANION_OPEN_EVENT, open);
    return () => window.removeEventListener(COMPANION_OPEN_EVENT, open);
  }, [startLaunch]);

  // The running native bubble is the single purple control. After quitting,
  // its heartbeat expires and the grey webpage launcher becomes available.
  if (active === true) return null;
  return <div className="fixed bottom-6 right-6 z-[70] print:hidden">
    <Dialog open={setupOpen} onOpenChange={(open) => {
      setSetupOpen(open);
      if (!open) {
        setError(null);
        setCheckingInstallation(false);
        if (launchTimer.current !== null) {
          window.clearTimeout(launchTimer.current);
          launchTimer.current = null;
        }
      }
    }}>
      <DialogContent className="max-w-[440px] gap-0 overflow-hidden p-0">
        {checkingInstallation ? <div className="flex min-h-56 flex-col items-center justify-center px-8 py-10 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-violet-100 text-violet-700">
            <LoaderCircle className="h-6 w-6 animate-spin" />
          </div>
          <DialogHeader className="mt-5">
            <DialogTitle>正在打开 Paperly Desktop Reader</DialogTitle>
            <DialogDescription className="pt-1">
              正在检测已安装的桌面工具…
            </DialogDescription>
          </DialogHeader>
        </div> : <>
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

          <a
            href="/downloads/Paperly-Companion-macOS.zip"
            download
            onClick={() => {
              setDownloaded(true);
              setError(null);
            }}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-violet-600 px-4 text-sm font-medium text-white transition-colors hover:bg-violet-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2"
          >
            {downloaded ? <CheckCircle2 className="h-4 w-4" /> : <Download className="h-4 w-4" />}
            {downloaded ? "已开始下载" : "下载 macOS 版"}
          </a>

          <div className="border-t pt-4">
            <p className="mb-3 text-xs text-muted-foreground">已经安装？打开后，网页会自动确认连接并收起这个入口。</p>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={launching}
              onClick={() => startLaunch(false)}
            >
              {launching && <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />}
              {launching ? "正在检测桌面工具…" : "我已安装，打开桌面浮窗"}
            </Button>
            {error && <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-xs leading-relaxed text-red-700">{error}</p>}
          </div>
        </div>
        </>}
      </DialogContent>
    </Dialog>
    <Button
      ref={launcherRef}
      size="icon"
      variant="secondary"
      disabled={launching}
      className="h-[42px] w-[42px] rounded-full border border-slate-200 bg-slate-100 text-slate-500 shadow-sm hover:bg-slate-200"
      aria-label="打开桌面浮窗工具"
      data-tooltip={"安装或打开桌面阅读工具\n在其他应用中继续阅读"}
      onClick={(event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        // screenX/screenY already include the real browser chrome and OS window
        // position. Apply only the viewport delta from the click to the button
        // center instead of estimating the title-bar height.
        launcherAnchor.current = {
          x: event.screenX + bounds.left + bounds.width / 2 - event.clientX,
          y: event.screenY + bounds.top + bounds.height / 2 - event.clientY,
        };
        setError(null);
        if (companionWasInstalled()) startLaunch(true);
        else {
          setCheckingInstallation(false);
          setSetupOpen(true);
        }
      }}
    >{launching ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <BookOpen className="h-4 w-4" strokeWidth={2} />}</Button>
  </div>;
}
