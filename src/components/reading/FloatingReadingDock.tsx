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
  const [setupOpen, setSetupOpen] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [launchNotice, setLaunchNotice] = useState<string | null>(null);
  const busy = useRef(false);
  const launcherRef = useRef<HTMLButtonElement | null>(null);
  const launcherAnchor = useRef<{ x: number; y: number } | null>(null);
  const launchController = useRef<AbortController | null>(null);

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
            setLaunchNotice(null);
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

  const launch = useCallback(async (showSetupOnFailure = false) => {
    if (busy.current) return;
    busy.current = true;
    setLaunching(true);
    setError(null);
    setLaunchNotice(null);
    setSetupOpen(false);
    const controller = new AbortController();
    launchController.current = controller;
    const deadline = Date.now() + COMPANION_CONFIRM_TIMEOUT_MS;
    const timer = window.setTimeout(() => {
      controller.abort();
      setLaunching(false);
    }, COMPANION_CONFIRM_TIMEOUT_MS);
    try {
      await openNativeReader(controller.signal);
      const confirmed = await waitForCompanion(deadline, controller.signal);
      if (!confirmed) {
        setLaunchNotice("暂未确认连接；若浮窗已打开可直接阅读。");
      }
    } catch (reason) {
      if (controller.signal.aborted) {
        setLaunchNotice("连接较慢，请重试；尚未安装可查看安装说明。");
      } else {
        setError(reason instanceof Error ? reason.message : "暂时无法打开桌面浮窗，请重试。");
        if (showSetupOnFailure) setSetupOpen(true);
      }
    } finally {
      window.clearTimeout(timer);
      if (launchController.current === controller) launchController.current = null;
      busy.current = false;
      setLaunching(false);
    }
  }, [openNativeReader, waitForCompanion]);

  const startLaunch = useCallback((showSetupOnFailure: boolean) => {
    setError(null);
    void launch(showSetupOnFailure);
  }, [launch]);

  useEffect(() => () => {
    launchController.current?.abort();
  }, []);

  useEffect(() => {
    const open = () => {
      setError(null);
      if (companionWasInstalled()) startLaunch(true);
      else {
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
          setSetupOpen(true);
        }
      }}
    >{launching ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <BookOpen className="h-4 w-4" strokeWidth={2} />}</Button>
    {launchNotice && <div role="status" className="absolute bottom-14 right-0 w-64 rounded-lg border bg-background p-3 text-xs text-muted-foreground shadow-sm">
      {launchNotice}
      <button type="button" className="mt-2 block text-primary underline" onClick={() => { setLaunchNotice(null); setSetupOpen(true); }}>查看安装说明</button>
    </div>}
  </div>;
}
