"use client";

import { useEffect, useState } from "react";
import { BookOpen, LogOut, Minus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { loadReadingSession, READING_SESSION_KEY, type ReadingSession } from "@/lib/reading-session";

type FallbackTarget = Pick<ReadingSession, "paperId" | "title" | "chineseTitle" | "page" | "pageOffset" | "markerPage" | "markerOffset" | "totalPages">;
type Suggestion = { id: string; title: string; chineseTitle: string | null };

function readQueryTarget(): FallbackTarget | null {
  const query = new URLSearchParams(window.location.search);
  const paperId = query.get("paperId");
  const title = query.get("title");
  if (!paperId || !title) return null;
  return {
    paperId,
    title,
    chineseTitle: query.get("chineseTitle") || null,
    page: Math.max(1, Number.parseInt(query.get("page") || "1", 10) || 1),
    pageOffset: Math.max(0, Math.min(1, Number.parseFloat(query.get("offset") || "0") || 0)),
    markerPage: undefined,
    markerOffset: undefined,
    totalPages: Math.max(0, Number.parseInt(query.get("totalPages") || "0", 10) || 0),
  };
}

export default function FloatingReaderPage() {
  const [target, setTarget] = useState<FallbackTarget | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [minimized, setMinimized] = useState(false);
  const [showExitMenu, setShowExitMenu] = useState(false);
  const [nativeMode, setNativeMode] = useState(false);

  useEffect(() => {
    setNativeMode(new URLSearchParams(window.location.search).get("native") === "1");
    setTarget(loadReadingSession() ?? readQueryTarget());
    const onStorage = (event: StorageEvent) => {
      if (event.key === READING_SESSION_KEY) setTarget(loadReadingSession() ?? readQueryTarget());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (!nativeMode) return;
    const previousHtmlBackground = document.documentElement.style.background;
    const previousBodyBackground = document.body.style.background;
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    return () => {
      document.documentElement.style.background = previousHtmlBackground;
      document.body.style.background = previousBodyBackground;
    };
  }, [nativeMode]);

  function nativeCommand(message: { type: "minimize" | "restore" | "exit" | "ready" } | { type: "open"; url: string }) {
    const bridge = (window as Window & {
      webkit?: { messageHandlers?: { paperlyNative?: { postMessage(value: unknown): void } } };
    }).webkit?.messageHandlers?.paperlyNative;
    bridge?.postMessage(message);
  }

  useEffect(() => {
    if (!nativeMode) return;
    const syncState = (event: Event) => setMinimized((event as CustomEvent<{ minimized?: boolean }>).detail?.minimized === true);
    window.addEventListener("paperly-native-window-state", syncState);
    nativeCommand({ type: "ready" });
    return () => window.removeEventListener("paperly-native-window-state", syncState);
  }, [nativeMode]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/reading-suggestions", { signal: controller.signal })
      .then((response) => response.ok ? response.json() as Promise<{ suggestions: Suggestion[] }> : { suggestions: [] })
      .then((payload) => setSuggestions(payload.suggestions ?? []))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  function minimize() {
    setMinimized(true);
    setShowExitMenu(false);
    if (nativeMode) nativeCommand({ type: "minimize" });
    else window.resizeTo(92, 92);
  }

  function restore() {
    setMinimized(false);
    setShowExitMenu(false);
    if (nativeMode) nativeCommand({ type: "restore" });
    else window.resizeTo(340, 360);
  }

  function exit() {
    if (nativeMode) nativeCommand({ type: "exit" });
    else window.close();
  }

  function openInReader(
    paperId = target?.paperId,
    page = target?.markerPage ?? target?.page ?? 1,
    offset = target?.markerPage ? target.markerOffset ?? 0 : target?.pageOffset ?? 0,
  ) {
    if (!paperId) return;
    const url = new URL(`/floating-reader/${paperId}`, window.location.origin);
    url.searchParams.set("native", nativeMode ? "1" : "0");
    url.searchParams.set("page", String(page));
    url.searchParams.set("offset", offset.toFixed(3));
    window.location.assign(url.toString());
  }

  const recommended = suggestions.filter((item) => item.id !== target?.paperId).slice(0, 2);
  const resumePage = target?.markerPage ?? target?.page ?? 1;

  if (minimized) return <main className="relative flex min-h-screen items-center justify-center bg-transparent p-0" onContextMenu={(event) => { event.preventDefault(); setShowExitMenu(true); }}>
    <button type="button" className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-none" aria-label="展开碎片阅读浮窗" onClick={restore}><BookOpen className="h-4 w-4" /></button>
    {showExitMenu && <div className="absolute bottom-1 right-1 rounded-lg border bg-background p-1" role="menu"><button type="button" className="flex items-center gap-2 rounded-md px-3 py-2 text-xs hover:bg-muted" role="menuitem" onClick={exit}><LogOut className="h-3.5 w-3.5" />退出浮窗</button></div>}
  </main>;

  return (
    <main className="flex min-h-screen flex-col bg-background p-3 text-foreground">
      <header className="flex items-center gap-2 border-b pb-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><BookOpen className="h-3.5 w-3.5" /></span>
        <div className="min-w-0 flex-1"><h1 className="text-xs font-semibold">碎片阅读</h1></div>
        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="最小化为桌面浮球" data-tooltip="最小化" onClick={minimize}><Minus /></Button>
      </header>
      {target ? <section className="mt-3 min-w-0">
        <p className="text-[11px] font-medium text-primary">继续上次阅读</p>
        <h2 className="mt-1 line-clamp-2 text-sm font-semibold leading-snug">{target.chineseTitle || target.title}</h2>
        <div className="mt-3 flex items-center gap-3">
          <p className="min-w-0 flex-1 text-[11px] text-muted-foreground">第 {resumePage} 页{target.totalPages > 0 ? ` / ${target.totalPages}` : ""}</p>
          <Button size="sm" className="h-8 px-3 text-xs" onClick={() => openInReader()}><BookOpen />浮窗阅读</Button>
        </div>
      </section> : <p className="mt-6 text-sm text-muted-foreground">还没有可继续的阅读记录。</p>}
      {recommended.length > 0 && <section className="mt-3 border-t pt-2">
        <p className="mb-1 text-[10px] font-medium text-muted-foreground">接下来可以读</p>
        <div className="space-y-0.5">{recommended.map((paper) => <button key={paper.id} type="button" className="flex w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-left hover:bg-muted" onClick={() => openInReader(paper.id, 1, 0)}><BookOpen className="h-3 w-3 shrink-0 text-primary" /><span className="line-clamp-1 min-w-0 flex-1 text-[11px]">{paper.chineseTitle || paper.title}</span></button>)}</div>
      </section>}
    </main>
  );
}
