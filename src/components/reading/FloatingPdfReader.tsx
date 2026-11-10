"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { BookOpen, ChevronLeft, ChevronRight, ExternalLink, Flag, LoaderCircle, Minus, ZoomIn, ZoomOut } from "lucide-react";
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from "pdfjs-dist";
import { Button } from "@/components/ui/button";
import { ContinuousPDFPage } from "@/components/reader/ContinuousPDFPage";
import { ReadingMarker } from "@/components/reading/ReadingMarker";
import { getTranslatePdfStatusAction, startTranslatePdfAction, type TranslationStatus } from "@/features/papers/translate-pdf-action";
import { savePaperReadingProgressAction } from "@/features/papers/reading-progress-action";
import { saveReadingSession } from "@/lib/reading-session";
import { readingMarkerFromPoint } from "@/lib/reading-marker";

GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

type NativeBridge = { postMessage(value: unknown): void };
type ReadingSuggestion = { id: string; title: string; chineseTitle: string | null };

function nativeBridge(): NativeBridge | undefined {
  return (window as Window & {
    webkit?: { messageHandlers?: { paperlyNative?: NativeBridge } };
  }).webkit?.messageHandlers?.paperlyNative;
}

export type FloatingPdfReaderProps = {
  paperId: string;
  title: string;
  chineseTitle: string | null;
  initialPage: number;
  initialPageOffset: number;
  initialMarkerPage?: number;
  initialMarkerOffset?: number;
  initialUrl: string | null;
};

export function FloatingPdfReader({
  paperId,
  title,
  chineseTitle,
  initialPage,
  initialPageOffset,
  initialMarkerPage,
  initialMarkerOffset,
  initialUrl,
}: FloatingPdfReaderProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollFrameRef = useRef<number | null>(null);
  const zoomRef = useRef(1);
  const zoomFrameRef = useRef<number | null>(null);
  const pendingZoomRef = useRef<number | null>(null);
  const zoomAnchorRef = useRef<{ page: number; xRatio: number; yRatio: number; pointerX: number; pointerY: number } | null>(null);
  const gestureStartZoomRef = useRef(1);
  const dragRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const markerTouchedRef = useRef(false);
  const markerDragRef = useRef(false);
  const [pdfDocument, setPdfDocument] = useState<PDFDocumentProxy | null>(null);
  const [url, setUrl] = useState(initialUrl);
  const [page, setPage] = useState(Math.max(1, initialPage));
  const [pageOffset, setPageOffset] = useState(Math.max(0, Math.min(1, initialPageOffset)));
  const [marker, setMarker] = useState<{ page: number; offset: number } | null>(() => initialMarkerPage
    ? { page: initialMarkerPage, offset: Math.max(0, Math.min(1, initialMarkerOffset ?? 0)) }
    : null);
  const [pageSize, setPageSize] = useState({ width: 612, height: 792 });
  const [status, setStatus] = useState<TranslationStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [renderZoom, setRenderZoom] = useState(1);
  const [completed, setCompleted] = useState(false);
  const [suggestions, setSuggestions] = useState<ReadingSuggestion[]>([]);

  useEffect(() => {
    zoomRef.current = zoom;
    nativeBridge()?.postMessage({ type: "diagnostic", event: "pdf-zoom-applied", zoom });
  }, [zoom]);

  useEffect(() => {
    const previousHtmlBackground = document.documentElement.style.background;
    const previousBodyBackground = document.body.style.background;
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    return () => {
      document.documentElement.style.background = previousHtmlBackground;
      document.body.style.background = previousBodyBackground;
    };
  }, []);

  useEffect(() => {
    if (!completed) return;
    const controller = new AbortController();
    fetch("/api/reading-suggestions", { signal: controller.signal })
      .then((response) => response.ok ? response.json() as Promise<{ suggestions: ReadingSuggestion[] }> : { suggestions: [] })
      .then((payload) => setSuggestions((payload.suggestions ?? []).filter((item) => item.id !== paperId).slice(0, 3)))
      .catch(() => undefined);
    return () => controller.abort();
  }, [completed, paperId]);

  useEffect(() => {
    const bridge = nativeBridge();
    if (!bridge) return;
    const syncState = (event: Event) => {
      const detail = (event as CustomEvent<{ minimized?: boolean }>).detail;
      setMinimized(detail?.minimized === true);
    };
    window.addEventListener("paperly-native-window-state", syncState);
    bridge.postMessage({ type: "ready" });
    return () => window.removeEventListener("paperly-native-window-state", syncState);
  }, []);

  useEffect(() => {
    if (url) return;
    let cancelled = false;
    void startTranslatePdfAction(paperId).then((next) => {
      if (cancelled) return;
      setStatus(next);
      if (next.url) setUrl(next.url);
      else if (next.previewUrl) setUrl(`${next.previewUrl}?revision=${next.previewPages}`);
      else if (next.state === "error") setError(next.error);
    }).catch((reason) => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : "无法生成中文译文");
    });
    return () => { cancelled = true; };
  }, [paperId, url]);

  useEffect(() => {
    if (url && status?.state !== "running") return;
    const timer = window.setInterval(() => {
      void getTranslatePdfStatusAction(paperId).then((next) => {
        setStatus(next);
        if (next.state === "ready" && next.url) setUrl(next.url);
        else if (next.state === "running" && next.previewUrl && next.previewPages > 0) {
          setUrl(`${next.previewUrl}?revision=${next.previewPages}`);
        } else if (next.state === "error") setError(next.error);
      }).catch(() => undefined);
    }, 1200);
    return () => window.clearInterval(timer);
  }, [paperId, status?.state, url]);

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    const startedAt = performance.now();
    nativeBridge()?.postMessage({ type: "diagnostic", event: "pdf-load-start", url });
    // Larger range chunks avoid dozens of authenticated round trips through the
    // private file proxy while keeping the document streamable.
    const task = getDocument({ url, rangeChunkSize: 1024 * 1024 });
    task.promise.then(async (loaded) => {
      if (cancelled) { await loaded.destroy(); return; }
      const resumePage = Math.min(Math.max(1, initialPage), loaded.numPages);
      const firstVisiblePage = await loaded.getPage(resumePage);
      const viewport = firstVisiblePage.getViewport({ scale: 1 });
      if (cancelled) return;
      setPdfDocument(loaded);
      setPageSize({ width: viewport.width, height: viewport.height });
      setPage((current) => Math.min(Math.max(1, current), loaded.numPages));
      setError(null);
      nativeBridge()?.postMessage({ type: "diagnostic", event: "pdf-load-ready", durationMs: Math.round(performance.now() - startedAt), pages: loaded.numPages, resumePage });
    }).catch(() => { if (!cancelled) setError("PDF 暂时无法加载"); });
    return () => {
      cancelled = true;
      window.setTimeout(() => { void task.destroy(); }, 0);
    };
  }, [initialPage, url]);

  useEffect(() => {
    const totalPages = pdfDocument?.numPages ?? status?.total ?? 0;
    const timer = window.setTimeout(() => {
      saveReadingSession({
        paperId,
        title,
        chineseTitle,
        page,
        pageOffset,
        markerPage: marker?.page,
        markerOffset: marker?.offset,
        totalPages,
        updatedAt: new Date().toISOString(),
      });
      if (totalPages > 0) {
        void savePaperReadingProgressAction(paperId, page, totalPages, pageOffset).catch(() => undefined);
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [chineseTitle, marker?.offset, marker?.page, pdfDocument?.numPages, page, pageOffset, paperId, status?.total, title]);

  const persistMarker = useCallback((next: { page: number; offset: number }, explicit: boolean) => {
    if (explicit) markerTouchedRef.current = true;
    setMarker(next);
    const totalPages = pdfDocument?.numPages ?? status?.total ?? 0;
    saveReadingSession({
      paperId,
      title,
      chineseTitle,
      page,
      pageOffset,
      markerPage: next.page,
      markerOffset: next.offset,
      totalPages,
      updatedAt: new Date().toISOString(),
    });
    void savePaperReadingProgressAction(paperId, page, totalPages, pageOffset, next).catch(() => undefined);
  }, [chineseTitle, page, pageOffset, paperId, pdfDocument?.numPages, status?.total, title]);

  const commitDefaultMarker = useCallback(() => {
    if (!markerTouchedRef.current) persistMarker({ page, offset: 0 }, false);
  }, [page, persistMarker]);

  useEffect(() => {
    if (minimized) commitDefaultMarker();
  }, [commitDefaultMarker, minimized]);

  useEffect(() => {
    const handlePageHide = () => commitDefaultMarker();
    window.addEventListener("pagehide", handlePageHide);
    return () => window.removeEventListener("pagehide", handlePageHide);
  }, [commitDefaultMarker]);

  useEffect(() => {
    const timer = window.setTimeout(() => setRenderZoom(zoom), 160);
    return () => window.clearTimeout(timer);
  }, [zoom]);

  const captureZoomAnchor = useCallback((pointerX: number, pointerY: number) => {
    const root = scrollRef.current;
    if (!root) return;
    const hit = document.elementFromPoint(pointerX, pointerY) as HTMLElement | null;
    const hitPage = hit?.closest<HTMLElement>("[data-pdf-page]");
    const pageElement = hitPage ?? Array.from(root.querySelectorAll<HTMLElement>("[data-pdf-page]"))
      .find((element) => {
        const bounds = element.getBoundingClientRect();
        return bounds.top <= pointerY && bounds.bottom >= pointerY;
      });
    if (!pageElement) return;
    const bounds = pageElement.getBoundingClientRect();
    zoomAnchorRef.current = {
      page: Number(pageElement.dataset.pdfPage),
      xRatio: Math.max(0, Math.min(1, (pointerX - bounds.left) / Math.max(1, bounds.width))),
      yRatio: Math.max(0, Math.min(1, (pointerY - bounds.top) / Math.max(1, bounds.height))),
      pointerX,
      pointerY,
    };
  }, []);

  useLayoutEffect(() => {
    const root = scrollRef.current;
    const anchor = zoomAnchorRef.current;
    if (!root || !anchor) return;
    const pageElement = root.querySelector<HTMLElement>(`[data-pdf-page="${anchor.page}"]`);
    if (!pageElement) return;
    const bounds = pageElement.getBoundingClientRect();
    root.scrollLeft += bounds.left + bounds.width * anchor.xRatio - anchor.pointerX;
    root.scrollTop += bounds.top + bounds.height * anchor.yRatio - anchor.pointerY;
    zoomAnchorRef.current = null;
  }, [zoom]);

  useEffect(() => {
    const root = scrollRef.current;
    // Minimizing replaces the reader DOM. Bind to the new scroll surface on
    // every restore, even when the already-loaded PDF document is unchanged.
    if (minimized || !root) return;
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      captureZoomAnchor(event.clientX, event.clientY);
      const sensitivity = event.deltaMode === 1 ? 0.04 : 0.002;
      const current = pendingZoomRef.current ?? zoomRef.current;
      pendingZoomRef.current = Math.max(0.7, Math.min(3, current * Math.exp(-event.deltaY * sensitivity)));
      if (zoomFrameRef.current !== null) return;
      zoomFrameRef.current = requestAnimationFrame(() => {
        zoomFrameRef.current = null;
        const next = pendingZoomRef.current;
        pendingZoomRef.current = null;
        if (next !== null) setZoom(Math.round(next * 1000) / 1000);
      });
    };
    const handleGestureStart = (event: Event) => {
      event.preventDefault();
      nativeBridge()?.postMessage({ type: "diagnostic", event: "gesturestart" });
      gestureStartZoomRef.current = zoomRef.current;
      const bounds = root.getBoundingClientRect();
      captureZoomAnchor(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
    };
    const handleGestureChange = (event: Event) => {
      event.preventDefault();
      const bounds = root.getBoundingClientRect();
      captureZoomAnchor(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
      const scale = Number((event as Event & { scale?: number }).scale ?? 1);
      nativeBridge()?.postMessage({ type: "diagnostic", event: "gesturechange", scale });
      setZoom(Math.max(0.7, Math.min(3, gestureStartZoomRef.current * scale)));
    };
    const handleNativeMagnify = (event: Event) => {
      const detail = (event as CustomEvent<{ phase?: string; magnification?: number; x?: number; y?: number }>).detail;
      nativeBridge()?.postMessage({ type: "diagnostic", event: "pdf-magnify-received", phase: detail?.phase, magnification: detail?.magnification, zoom: zoomRef.current });
      const bounds = root.getBoundingClientRect();
      const pointerX = Number.isFinite(detail?.x) ? detail.x! : bounds.left + bounds.width / 2;
      const pointerY = Number.isFinite(detail?.y) ? detail.y! : bounds.top + bounds.height / 2;
      if (detail?.phase === "delta") {
        captureZoomAnchor(pointerX, pointerY);
        setZoom((current) => Math.max(0.7, Math.min(3, current * (1 + (detail?.magnification ?? 0)))));
        return;
      }
      if (detail?.phase === "began") gestureStartZoomRef.current = zoomRef.current;
      captureZoomAnchor(pointerX, pointerY);
      setZoom(Math.max(0.7, Math.min(3, gestureStartZoomRef.current * (1 + (detail?.magnification ?? 0)))));
    };
    root.addEventListener("wheel", handleWheel, { passive: false });
    window.addEventListener("gesturestart", handleGestureStart, { passive: false, capture: true });
    window.addEventListener("gesturechange", handleGestureChange, { passive: false, capture: true });
    window.addEventListener("paperly-native-magnify", handleNativeMagnify);
    nativeBridge()?.postMessage({ type: "diagnostic", event: "pdf-input-ready", loaded: !!pdfDocument, focus: document.hasFocus() });
    return () => {
      root.removeEventListener("wheel", handleWheel);
      window.removeEventListener("gesturestart", handleGestureStart, true);
      window.removeEventListener("gesturechange", handleGestureChange, true);
      window.removeEventListener("paperly-native-magnify", handleNativeMagnify);
      if (zoomFrameRef.current !== null) cancelAnimationFrame(zoomFrameRef.current);
      zoomFrameRef.current = null;
      pendingZoomRef.current = null;
      nativeBridge()?.postMessage({ type: "diagnostic", event: "pdf-input-detached" });
    };
  }, [captureZoomAnchor, minimized, pdfDocument]);

  const openInWeb = useCallback(() => {
    commitDefaultMarker();
    const destination = new URL(`/papers/${paperId}?page=${page}`, window.location.origin).toString();
    const destinationUrl = new URL(destination);
    destinationUrl.searchParams.set("offset", pageOffset.toFixed(3));
    const bridge = nativeBridge();
    if (bridge) {
      setMinimized(true);
      bridge.postMessage({ type: "open", url: destinationUrl.toString() });
    }
    else window.open(destinationUrl.toString(), "paperly-main");
  }, [commitDefaultMarker, page, pageOffset, paperId]);

  const minimize = useCallback(() => {
    commitDefaultMarker();
    setMinimized(true);
    nativeBridge()?.postMessage({ type: "minimize" });
  }, [commitDefaultMarker]);
  const restore = useCallback(() => {
    setMinimized(false);
    nativeBridge()?.postMessage({ type: "restore" });
  }, []);
  const totalPages = pdfDocument?.numPages ?? status?.total ?? 0;
  const fitScale = pdfDocument ? Math.min(0.72, 350 / pageSize.width) : 0.62;
  const scale = fitScale * zoom;
  const crispScale = fitScale * renderZoom;

  const scrollToPage = useCallback((nextPage: number, offset = 0) => {
    const root = scrollRef.current;
    const target = root?.querySelector<HTMLElement>(`[data-pdf-page="${nextPage}"]`);
    if (!root || !target) return;
    const top = root.scrollTop + target.getBoundingClientRect().top - root.getBoundingClientRect().top - 12 + offset * target.getBoundingClientRect().height;
    root.scrollTo({ top, behavior: "smooth" });
    setPage(nextPage);
    setPageOffset(Math.max(0, Math.min(1, offset)));
  }, []);

  useEffect(() => {
    const handleNativeOpen = (event: Event) => {
      const raw = (event as CustomEvent<{ url?: string }>).detail?.url;
      if (!raw) return;
      try {
        const next = new URL(raw);
        const nextPage = Math.max(1, Number.parseInt(next.searchParams.get("page") || "1", 10) || 1);
        const nextOffset = Math.max(0, Math.min(1, Number.parseFloat(next.searchParams.get("offset") || "0") || 0));
        scrollToPage(Math.min(nextPage, pdfDocument?.numPages ?? nextPage), nextOffset);
        setMinimized(false);
      } catch { /* Ignore malformed native messages. */ }
    };
    window.addEventListener("paperly-native-open", handleNativeOpen);
    return () => window.removeEventListener("paperly-native-open", handleNativeOpen);
  }, [pdfDocument?.numPages, scrollToPage]);

  useEffect(() => {
    if (!pdfDocument) return;
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => scrollToPage(Math.min(initialPage, pdfDocument.numPages), initialPageOffset)));
    return () => cancelAnimationFrame(frame);
  }, [initialPage, initialPageOffset, pdfDocument, scrollToPage]);

  const updateReadingPosition = useCallback(() => {
    const root = scrollRef.current;
    if (!root) return;
    const midpoint = root.getBoundingClientRect().top + root.clientHeight * 0.4;
    const visiblePage = Array.from(root.querySelectorAll<HTMLElement>("[data-pdf-page]")).find((element) => element.getBoundingClientRect().bottom > midpoint);
    const current = Number(visiblePage?.dataset.pdfPage);
    if (!current || !visiblePage) return;
    const bounds = visiblePage.getBoundingClientRect();
    const offset = Math.max(0, Math.min(1, (midpoint - bounds.top) / Math.max(1, bounds.height)));
    setPage((previous) => previous === current ? previous : current);
    setPageOffset((previous) => Math.abs(previous - offset) > 0.015 ? offset : previous);
    if (root.scrollTop + root.clientHeight >= root.scrollHeight - 32) setCompleted(true);
  }, []);

  useEffect(() => {
    if (!completed || !pdfDocument) return;
    const end = { page: pdfDocument.numPages, offset: 1 };
    if (marker?.page === end.page && marker.offset === end.offset) return;
    persistMarker(end, true);
  }, [completed, marker?.offset, marker?.page, pdfDocument, persistMarker]);

  const handleScroll = useCallback(() => {
    if (scrollFrameRef.current !== null) return;
    scrollFrameRef.current = requestAnimationFrame(() => {
      scrollFrameRef.current = null;
      updateReadingPosition();
    });
  }, [updateReadingPosition]);

  const beginDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest("button, a, input, textarea, .pdf-text-layer span, .pdf-text-layer br")) return;
    // Leave text spans to WebKit's selection/copy handling. Only blank space
    // starts panning, and must not create a text selection while dragging.
    event.preventDefault();
    window.getSelection()?.removeAllRanges();
    const root = event.currentTarget;
    dragRef.current = { x: event.clientX, y: event.clientY, left: root.scrollLeft, top: root.scrollTop };
    root.style.cursor = "grabbing";
    root.setPointerCapture(event.pointerId);
  }, []);
  const moveDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    event.preventDefault();
    event.currentTarget.scrollLeft = drag.left - (event.clientX - drag.x);
    event.currentTarget.scrollTop = drag.top - (event.clientY - drag.y);
  }, []);
  const endDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    event.currentTarget.style.cursor = "";
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }, []);

  const beginMarkerDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    markerDragRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    nativeBridge()?.postMessage({ type: "diagnostic", event: "marker-drag-start", pointerId: event.pointerId });
    nativeBridge()?.postMessage({ type: "cursor", cursor: "marker-drag" });
    nativeBridge()?.postMessage({ type: "interactionStart" });
  }, []);

  const enterMarkerHotZone = useCallback(() => {
    nativeBridge()?.postMessage({ type: "cursor", cursor: "marker-hover" });
  }, []);

  const enterFlagHotZone = useCallback(() => {
    nativeBridge()?.postMessage({ type: "cursor", cursor: "flag-hover" });
  }, []);

  const leaveMarkerHotZone = useCallback(() => {
    if (!markerDragRef.current) nativeBridge()?.postMessage({ type: "cursor", cursor: "default" });
  }, []);

  const moveMarkerDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!markerDragRef.current) return;
    event.preventDefault();
  }, []);

  const finishMarkerDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!markerDragRef.current) return;
    markerDragRef.current = false;
    event.preventDefault();
    event.stopPropagation();
    // Release capture before moving the marker: persisting can unmount the
    // source button when the marker moves to another PDF page.
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      const root = scrollRef.current;
      const bounds = root?.getBoundingClientRect();
      const inside = bounds && event.clientX >= bounds.left && event.clientX <= bounds.right
        && event.clientY >= bounds.top && event.clientY <= bounds.bottom;
      const next = root && inside ? readingMarkerFromPoint(root, event.clientY) : null;
      nativeBridge()?.postMessage({ type: "diagnostic", event: "marker-drag-end", x: event.clientX, y: event.clientY, target: next });
      if (next) persistMarker(next, true);
    } finally {
      nativeBridge()?.postMessage({ type: "cursor", cursor: "default" });
      nativeBridge()?.postMessage({ type: "interactionEnd" });
    }
  }, [persistMarker]);

  const cancelMarkerDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!markerDragRef.current) return;
    markerDragRef.current = false;
    nativeBridge()?.postMessage({ type: "diagnostic", event: "marker-drag-cancel", pointerId: event.pointerId });
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    nativeBridge()?.postMessage({ type: "cursor", cursor: "default" });
    nativeBridge()?.postMessage({ type: "interactionEnd" });
  }, []);

  const markerOverlay = useCallback((pageNumber: number) => marker?.page === pageNumber
    ? <ReadingMarker
        paperId={paperId}
        page={marker.page}
        offset={marker.offset}
        compact
        onPointerDown={beginMarkerDrag}
        onPointerMove={moveMarkerDrag}
        onPointerUp={finishMarkerDrag}
        onPointerCancel={cancelMarkerDrag}
        onPointerEnter={enterMarkerHotZone}
        onPointerLeave={leaveMarkerHotZone}
      />
    : null, [beginMarkerDrag, cancelMarkerDrag, enterMarkerHotZone, finishMarkerDrag, leaveMarkerHotZone, marker, moveMarkerDrag, paperId]);

  const openSuggestion = useCallback((nextPaperId: string) => {
    const next = new URL(`/floating-reader/${nextPaperId}`, window.location.origin);
    next.searchParams.set("native", new URLSearchParams(window.location.search).get("native") === "1" ? "1" : "0");
    next.searchParams.set("page", "1");
    next.searchParams.set("offset", "0");
    window.location.assign(next.toString());
  }, []);

  if (minimized) return <main className="flex h-screen items-center justify-center bg-transparent" onContextMenu={(event) => { event.preventDefault(); nativeBridge()?.postMessage({ type: "exit" }); }}>
    <button type="button" className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md ring-1 ring-black/10" aria-label="展开中文阅读浮窗" onClick={restore}><BookOpen className="h-4 w-4" /></button>
  </main>;

  return <main className="flex h-screen flex-col overflow-hidden rounded-[20px] border border-slate-200/70 bg-background text-foreground shadow-[inset_0_0_0_1px_rgba(148,163,184,0.04)]">
    <header className="flex shrink-0 items-center gap-2 border-b border-slate-200/70 px-3 py-2">
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-primary"><BookOpen className="h-3.5 w-3.5" /></span>
      <h1 className="min-w-0 flex-1 truncate text-xs font-semibold">{chineseTitle || title}</h1>
      <Button
        variant="ghost"
        size="icon"
        className="h-7 w-7 cursor-grab text-foreground active:cursor-grabbing"
        aria-label="拖动旗帜到正文，标记阅读位置"
        data-tooltip="拖到正文标记读到的位置"
        onPointerDown={beginMarkerDrag}
        onPointerMove={moveMarkerDrag}
        onPointerUp={finishMarkerDrag}
        onPointerCancel={cancelMarkerDrag}
        onPointerEnter={enterFlagHotZone}
        onPointerLeave={leaveMarkerHotZone}
      ><Flag className="h-4 w-4" strokeWidth={2} /></Button>
      <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="收起为浮球" onClick={minimize}><Minus className="h-4 w-4" /></Button>
    </header>

    <div ref={scrollRef} onScroll={handleScroll} onPointerDown={beginDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} className="min-h-0 flex flex-1 cursor-default items-start overflow-auto overscroll-none bg-muted/30 p-3">
      {pdfDocument ? <div className="flex min-w-full flex-col gap-3">
        {Array.from({ length: pdfDocument.numPages }, (_, index) => <ContinuousPDFPage
          key={index + 1}
          document={pdfDocument}
          pageNumber={index + 1}
          displayScale={scale}
          renderScale={crispScale}
          scrollRoot={scrollRef}
          baseSize={pageSize}
          layerProps={{ className: "select-text" }}
        >{markerOverlay(index + 1)}</ContinuousPDFPage>)}
        {completed && <section className="mx-auto w-full max-w-[360px] cursor-default rounded-2xl border bg-background p-4 shadow-sm">
          <p className="text-xs font-semibold text-primary">已读到全文末尾</p>
          <h2 className="mt-1 text-sm font-semibold">接下来可以读</h2>
          <div className="mt-2 space-y-1">{suggestions.length > 0 ? suggestions.map((item) => <button key={item.id} type="button" className="flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left hover:bg-muted" onClick={() => openSuggestion(item.id)}><BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" /><span className="line-clamp-2 text-xs leading-relaxed">{item.chineseTitle || item.title}</span></button>) : <p className="text-xs text-muted-foreground">暂时没有新的推荐。</p>}</div>
        </section>}
      </div> : <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center">
        {status?.state === "running" && <LoaderCircle className="h-6 w-6 animate-spin text-primary" />}
        <p className="text-sm font-medium">{error || "正在加载 PDF…"}</p>
      </div>}
    </div>

    <footer className="flex shrink-0 items-center gap-1 border-t border-slate-200/70 bg-background px-2 py-2">
      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="上一页" disabled={page <= 1} onClick={() => scrollToPage(Math.max(1, page - 1))}><ChevronLeft /></Button>
      <p className="min-w-0 flex-1 text-center text-xs tabular-nums text-muted-foreground">{page}{totalPages > 0 ? ` / ${totalPages}` : ""}</p>
      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="下一页" disabled={totalPages > 0 && page >= totalPages} onClick={() => scrollToPage(totalPages > 0 ? Math.min(totalPages, page + 1) : page + 1)}><ChevronRight /></Button>
      <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="缩小浮窗论文" disabled={zoom <= 0.7} onClick={() => { const root = scrollRef.current; if (root) { const bounds = root.getBoundingClientRect(); captureZoomAnchor(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2); } setZoom((current) => Math.max(0.7, Number((current - 0.1).toFixed(1)))); }}><ZoomOut className="h-3.5 w-3.5" /></Button>
      <button type="button" className="w-9 text-center text-[11px] tabular-nums text-muted-foreground" aria-label={`当前缩放 ${Math.round(zoom * 100)}%，点击恢复`} data-tooltip="恢复适合宽度" onClick={() => { const root = scrollRef.current; if (root) { const bounds = root.getBoundingClientRect(); captureZoomAnchor(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2); } setZoom(1); }}>{Math.round(zoom * 100)}%</button>
      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="放大浮窗论文" disabled={zoom >= 3} onClick={() => { const root = scrollRef.current; if (root) { const bounds = root.getBoundingClientRect(); captureZoomAnchor(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2); } setZoom((current) => Math.min(3, Number((current + 0.1).toFixed(1)))); }}><ZoomIn className="h-3.5 w-3.5" /></Button>
      <Button size="sm" className="ml-1 h-8 px-3 text-xs" onClick={openInWeb}><ExternalLink className="h-3.5 w-3.5" />网页继续</Button>
    </footer>
  </main>;
}
