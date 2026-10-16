"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  getDocument,
  GlobalWorkerOptions,
  OPS,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import { Button } from "@/components/ui/button";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Columns2, FileText, Highlighter, Languages, LoaderCircle, Square } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PDFToolbar } from "./PDFToolbar";
import { PaperNavigator } from "./PaperNavigator";
import { SelectionMenu } from "./SelectionMenu";
import { HighlightList } from "./HighlightList";
import { TranslatedPDFPane } from "./TranslatedPDFPane";
import { ContinuousPDFPage } from "./ContinuousPDFPage";
import { MissingPdfState } from "./MissingPdfState";
import { setPaperCoverAction } from "@/features/papers/set-paper-cover-action";
import { cancelTranslatePdfAction, getTranslatePdfStatusAction, startTranslatePdfAction, type TranslationMode, type TranslationStatus } from "@/features/papers/translate-pdf-action";
import { selectedTranslationMode, validTranslationVariants } from "@/features/papers/translation-cache";
import { createHighlightAction } from "@/features/highlights/highlight-actions";
import {
  createCardFromSelectionAction,
  generateCardDraftAction,
} from "@/features/knowledge-cards/card-actions";
import type { Paper } from "@/types/paper";
import type { Highlight, HighlightPosition } from "@/types/highlight";

GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

type SelectionState = {
  text: string;
  page: number;
  position: HighlightPosition;
  x: number;
  y: number;
};

type CoverRect = { x: number; y: number; width: number; height: number };
type PdfSurface = "source" | "translated";
type PdfViewMode = "source" | "translated" | "split";
type Matrix = [number, number, number, number, number, number];
type ImagePreview = { src: string; page: number; surface: PdfSurface; width: number; height: number; region: CoverRect; regionIndex: number };

function multiplyMatrix(left: Matrix, right: Matrix): Matrix {
  const [a, b, c, d, e, f] = left;
  const [g, h, i, j, k, l] = right;
  return [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
}

async function imageRegions(document: PDFDocumentProxy, pageNumber: number): Promise<CoverRect[]> {
  const page = await document.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const operators = await page.getOperatorList();
  const stack: Matrix[] = [];
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  const regions: CoverRect[] = [];
  for (let index = 0; index < operators.fnArray.length; index++) {
    const operator = operators.fnArray[index];
    if (operator === OPS.save) stack.push([...matrix]);
    else if (operator === OPS.restore) matrix = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    else if (operator === OPS.transform) matrix = multiplyMatrix(matrix, operators.argsArray[index] as Matrix);
    else if (operator === OPS.paintImageXObject || operator === OPS.paintInlineImageXObject) {
      const points = ([[0, 0], [1, 0], [0, 1], [1, 1]] as const).map(([x, y]) => viewport.convertToViewportPoint(matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]));
      const left = clamp01(Math.min(...points.map(point => point[0])) / viewport.width);
      const top = clamp01(Math.min(...points.map(point => point[1])) / viewport.height);
      const right = clamp01(Math.max(...points.map(point => point[0])) / viewport.width);
      const bottom = clamp01(Math.max(...points.map(point => point[1])) / viewport.height);
      const region = { x: left, y: top, width: right - left, height: bottom - top };
      if (region.width >= 0.04 && region.height >= 0.04 && region.width * region.height >= 0.004 && region.width * region.height < 0.85) regions.push(region);
    }
  }
  return regions.sort((left, right) => left.width * left.height - right.width * right.height);
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function translationStageLabel(stage?: string): string {
  if (!stage) return "准备中";
  if (stage.includes("Translate Paragraphs")) return "翻译段落";
  if (stage.includes("Parse")) return "解析原文与版面";
  if (stage.includes("Typesetting") || stage.includes("drawing")) return "排版生成 PDF";
  if (stage.includes("Fonts")) return "嵌入字体";
  return stage;
}

function translationModeLabel(mode?: TranslationMode | null): string {
  return mode === "hunyuan" ? "混元 API" : "本地 Qwen";
}

function scheduleIdle(task: () => void): void {
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(task, { timeout: 1200 });
  } else {
    window.setTimeout(task, 0);
  }
}

function synchronizedPosition(source: HTMLDivElement, target: HTMLDivElement): { top: number; left: number; page: number | null } {
  const sourceBounds = source.getBoundingClientRect();
  const anchor = sourceBounds.top + Math.min(source.clientHeight * 0.35, 120);
  const visiblePage = Array.from(source.querySelectorAll<HTMLElement>("[data-pdf-page]"))
    .find((element) => element.getBoundingClientRect().bottom > anchor);
  const page = visiblePage ? Number(visiblePage.dataset.pdfPage) : null;
  const targetPage = page ? target.querySelector<HTMLElement>(`[data-pdf-page="${page}"]`) : null;
  const maxTargetTop = Math.max(0, target.scrollHeight - target.clientHeight);
  let top = source.scrollTop / Math.max(1, source.scrollHeight - source.clientHeight) * maxTargetTop;
  if (visiblePage && targetPage) {
    const sourcePageBounds = visiblePage.getBoundingClientRect();
    const fraction = (anchor - sourcePageBounds.top) / Math.max(1, sourcePageBounds.height);
    const targetPageBounds = targetPage.getBoundingClientRect();
    top = target.scrollTop + targetPageBounds.top - target.getBoundingClientRect().top
      + fraction * targetPageBounds.height - (anchor - sourceBounds.top);
  }
  const maxTargetLeft = Math.max(0, target.scrollWidth - target.clientWidth);
  const left = source.scrollLeft / Math.max(1, source.scrollWidth - source.clientWidth) * maxTargetLeft;
  return { top: Math.max(0, Math.min(maxTargetTop, top)), left: Math.max(0, Math.min(maxTargetLeft, left)), page };
}

function flashNavigatorLocation(roots: Array<HTMLDivElement | null>, page: number, top: number, title?: string) {
  const show = (attempt = 0) => {
    const sourceRoot = roots[0];
    const sourcePage = sourceRoot?.querySelector<HTMLElement>(`[data-pdf-page="${page}"]`);
    const sourceLayer = sourcePage?.firstElementChild as HTMLDivElement | null;
    const textLayer = sourceLayer?.querySelector<HTMLDivElement>(".pdf-text-layer");
    if (!sourceLayer || !textLayer) {
      if (attempt < 8) window.setTimeout(() => show(attempt + 1), 100);
      return;
    }
    const exact = title ? findQuotePosition(textLayer, sourceLayer, title, page) : null;
    const position: HighlightPosition = exact ?? { page, rects: [{ x: 0.025, y: Math.max(0, Math.min(0.97, top)), width: 0.95, height: 0.024 }] };
    for (const root of roots) {
      const pageElement = root?.querySelector<HTMLElement>(`[data-pdf-page="${page}"]`);
      const layer = pageElement?.firstElementChild as HTMLDivElement | null;
      if (!root || !layer) continue;
      layer.querySelectorAll("[data-navigator-highlight]").forEach(element => element.remove());
      for (const rect of position.rects) {
        const marker = window.document.createElement("div");
        marker.dataset.navigatorHighlight = "true";
        marker.style.cssText = `position:absolute;left:${rect.x * 100}%;top:${rect.y * 100}%;width:${rect.width * 100}%;height:${rect.height * 100}%;border-radius:3px;background:rgba(250,204,21,.3);box-shadow:0 0 0 1px rgba(234,179,8,.45);pointer-events:none;z-index:12;opacity:0;transition:opacity .18s ease;`;
        layer.appendChild(marker);
        requestAnimationFrame(() => { marker.style.opacity = "1"; });
        window.setTimeout(() => {
          marker.style.opacity = "0";
          window.setTimeout(() => marker.remove(), 220);
        }, 2200);
      }
      if (exact) scrollToPosition(root, layer, position);
    }
  };
  window.setTimeout(() => show(), 180);
}

export function PDFViewer({
  paper,
  initialHighlights,
  initialPage = 1,
  initialHighlightId,
  compact = false,
  sourceFocus,
  detailMode = false,
}: {
  paper: Paper;
  initialHighlights: Highlight[];
  initialPage?: number;
  initialHighlightId?: string;
  compact?: boolean;
  sourceFocus?: { text: string | null; position: HighlightPosition | null };
  detailMode?: boolean;
}) {
  const router = useRouter();
  const localTranslationEnabled = process.env.NODE_ENV !== "production";
  const defaultTranslationMode: TranslationMode = localTranslationEnabled ? "local" : "hunyuan";
  const savedTranslationVariants = validTranslationVariants(paper.ai_values, paper.pdf_source);
  const savedTranslationMode = selectedTranslationMode(paper.ai_values);
  const initialTranslationMode: TranslationMode | null = savedTranslationMode && savedTranslationVariants[savedTranslationMode]
    ? savedTranslationMode
    : savedTranslationVariants.local ? "local" : savedTranslationVariants.hunyuan ? "hunyuan" : null;
  const [showHighlights, setShowHighlights] = useState(false);
  const [translatedPdfUrl, setTranslatedPdfUrl] = useState<string | null>(initialTranslationMode ? savedTranslationVariants[initialTranslationMode]?.url ?? null : null);
  const [pdfViewMode, setPdfViewMode] = useState<PdfViewMode>(initialTranslationMode ? "split" : "source");
  const [selectedMode, setSelectedMode] = useState<TranslationMode | null>(initialTranslationMode);
  const [generatedModes, setGeneratedModes] = useState<Record<TranslationMode, boolean>>({ local: Boolean(savedTranslationVariants.local), hunyuan: Boolean(savedTranslationVariants.hunyuan) });
  const [switchingMode, setSwitchingMode] = useState<TranslationMode | null>(null);
  const pendingTranslationModeRef = useRef<TranslationMode | null>(null);
  const pendingViewModeRef = useRef<PdfViewMode | null>(null);
  const stableTranslationRef = useRef<{ mode: TranslationMode | null; url: string | null }>({
    mode: initialTranslationMode,
    url: initialTranslationMode ? savedTranslationVariants[initialTranslationMode]?.url ?? null : null,
  });
  const previewPagesRef = useRef(0);
  const [translatingPdf, setTranslatingPdf] = useState(false);
  const [translationStatus, setTranslationStatus] = useState<TranslationStatus | null>(null);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [translationRevision, setTranslationRevision] = useState(0);
  const [coverMode, setCoverMode] = useState(false);
  const [coverMenu, setCoverMenu] = useState<{ x: number; y: number } | null>(null);
  const [coverRect, setCoverRect] = useState<CoverRect | null>(null);
  const [coverPage, setCoverPage] = useState<number | null>(null);
  const [coverSurface, setCoverSurface] = useState<PdfSurface>("source");
  const [hoverCoverRect, setHoverCoverRect] = useState<CoverRect | null>(null);
  const [hoverCoverPage, setHoverCoverPage] = useState<number | null>(null);
  const [hoverCoverSurface, setHoverCoverSurface] = useState<PdfSurface>("source");
  const [coverSaving, setCoverSaving] = useState(false);
  const [coverMessage, setCoverMessage] = useState<string | null>(null);
  const [imagePreview, setImagePreview] = useState<ImagePreview | null>(null);
  const [imagePreviewLoading, setImagePreviewLoading] = useState(false);
  const [, setImageRegionsRevision] = useState(0);
  const [scale, setScale] = useState(1.5);
  const [renderScale, setRenderScale] = useState(1.5);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [translatedDoc, setTranslatedDoc] = useState<PDFDocumentProxy | null>(null);
  const [pageSize, setPageSize] = useState({ width: 918, height: 1188 });
  const [numPages, setNumPages] = useState(0);
  const [page, setPage] = useState(initialPage);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sourceLocated, setSourceLocated] = useState<boolean | null>(null);
  const [locatedFocusPosition, setLocatedFocusPosition] = useState<HighlightPosition | null>(null);

  const [highlights, setHighlights] = useState<Highlight[]>(initialHighlights);
  const [selection, setSelection] = useState<SelectionState | null>(null);
  const [noteTarget, setNoteTarget] = useState<SelectionState | null>(null);
  const [noteText, setNoteText] = useState("");
  const [cardSource, setCardSource] = useState<{
    text: string;
    page: number;
    position: HighlightPosition;
  } | null>(null);
  const [cardTitle, setCardTitle] = useState("");
  const [cardContent, setCardContent] = useState("");
  const [cardLoading, setCardLoading] = useState(false);

  const pageLayerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const userZoomedRef = useRef(false);
  const scaleRef = useRef(scale);
  const pendingZoomScaleRef = useRef<number | null>(null);
  const zoomFrameRef = useRef<number | null>(null);
  const zoomAnchorRef = useRef<{ root: HTMLDivElement; x: number; y: number; pointerX: number; pointerY: number } | null>(null);
  const scrollFrameRef = useRef<Record<PdfSurface, number | null>>({ source: null, translated: null });
  const translatedScrollRef = useRef<HTMLDivElement>(null);
  const syncedScrollRef = useRef({ source: { top: -1, left: -1 }, translated: { top: -1, left: -1 } });
  const pendingHighlightRef = useRef<Highlight | null>(null);
  const coverStartRef = useRef<{ x: number; y: number } | null>(null);
  const coverAdjustRef = useRef<{ handle: "move" | "nw" | "ne" | "sw" | "se"; rect: CoverRect; startX: number; startY: number; pageWidth: number; pageHeight: number; capture: HTMLDivElement } | null>(null);
  const imageRegionsRef = useRef(new Map<string, CoverRect[]>());
  const imageRegionsPendingRef = useRef(new Map<string, Promise<void>>());
  const imagePreviewRequestRef = useRef(0);
  const coverModeRef = useRef(coverMode);
  const pdfDocRef = useRef(pdfDoc);
  const translatedDocRef = useRef(translatedDoc);
  coverModeRef.current = coverMode;
  pdfDocRef.current = pdfDoc;
  translatedDocRef.current = translatedDoc;
  scaleRef.current = scale;
  const focusText = sourceFocus?.text;
  const focusPosition = sourceFocus?.position;

  useEffect(() => {
    const beginCoverSelection = (event: Event) => {
      if ((event as CustomEvent<{ paperId: string }>).detail?.paperId !== paper.id) return;
      setCoverMode(true);
      setCoverRect(null);
      setCoverPage(null);
      setCoverSurface("source");
      setHoverCoverRect(null);
      setHoverCoverPage(null);
      setCoverMenu(null);
      setCoverMessage(null);
      coverStartRef.current = null;
      coverAdjustRef.current = null;
    };
    window.addEventListener("paperly:select-cover", beginCoverSelection);
    return () => window.removeEventListener("paperly:select-cover", beginCoverSelection);
  }, [paper.id]);

  const ensureImageRegions = useCallback(async (pageNumber: number, surface: PdfSurface) => {
    const document = surface === "source" ? pdfDocRef.current : translatedDocRef.current;
    const key = `${surface}:${pageNumber}`;
    if (!document || imageRegionsRef.current.has(key)) return;
    const pending = imageRegionsPendingRef.current.get(key);
    if (pending) return pending;
    const task = (async () => {
      try {
        imageRegionsRef.current.set(key, await imageRegions(document, pageNumber));
        setImageRegionsRevision((current) => current + 1);
      }
      catch { imageRegionsRef.current.set(key, []); }
      finally { imageRegionsPendingRef.current.delete(key); }
    })();
    imageRegionsPendingRef.current.set(key, task);
    return task;
  }, []);

  useEffect(() => {
    imageRegionsRef.current.clear();
    imageRegionsPendingRef.current.clear();
  }, [pdfDoc, translatedDoc]);

  useEffect(() => {
    if (!coverMode || !pdfDoc) return;
    for (const [surface, root] of [["source", scrollRef.current], ["translated", translatedScrollRef.current]] as const) {
      for (const layer of root?.querySelectorAll<HTMLElement>("[data-pdf-page]") ?? []) {
        if (layer.querySelector("canvas")) void ensureImageRegions(Number(layer.dataset.pdfPage), surface);
      }
    }
  }, [coverMode, pdfDoc, translatedDoc, ensureImageRegions]);

  useEffect(() => {
    if (!detailMode || !paper.pdf_source || translatedPdfUrl || paper.ai_values.__translated_pdf_validation === "invalid") return;
    let cancelled = false;
    void startTranslatePdfAction(paper.id).then((result) => {
      if (cancelled) return;
      setTranslationStatus(result);
      if (result.state === "ready" && result.url) {
        setTranslatedPdfUrl(result.url);
        const completedMode = result.mode ?? "local";
        setSelectedMode(completedMode);
        setGeneratedModes((current) => ({ ...current, [completedMode]: true }));
        stableTranslationRef.current = { mode: completedMode, url: result.url };
      } else if (result.state === "running") {
        pendingTranslationModeRef.current = "local";
        setTranslatingPdf(true);
      } else if (result.state === "error") setTranslateError(result.error);
    }).catch((error) => {
      if (!cancelled) setTranslateError(error instanceof Error ? error.message : "自动翻译启动失败");
    });
    return () => { cancelled = true; };
  }, [detailMode, paper.id, paper.pdf_source, paper.ai_values.__translated_pdf_validation, translatedPdfUrl]);

  useEffect(() => {
    const timer = window.setTimeout(() => setRenderScale(scale), 180);
    return () => window.clearTimeout(timer);
  }, [scale]);

  useEffect(() => () => {
    if (zoomFrameRef.current !== null) cancelAnimationFrame(zoomFrameRef.current);
    for (const frame of Object.values(scrollFrameRef.current)) {
      if (frame !== null) cancelAnimationFrame(frame);
    }
  }, []);

  useEffect(() => {
    if (!pdfDoc || !scrollRef.current) return;
    const container = scrollRef.current;
    const fitPage = () => {
      if (userZoomedRef.current) return;
      const next = Math.min((container.clientWidth - 48) / pageSize.width, (container.clientHeight - 48) / pageSize.height);
      if (next > 0) setScale(Math.max(0.1, Math.min(3, next)));
    };
    const observer = new ResizeObserver(fitPage);
    observer.observe(container);
    fitPage();
    return () => observer.disconnect();
  }, [pdfDoc, pageSize]);

  useEffect(() => {
    if (!translatingPdf) return;
    const timer = window.setInterval(() => {
      void getTranslatePdfStatusAction(paper.id).then((result) => {
        setTranslationStatus(result);
        if (result.state === "running" && result.previewUrl && result.previewPages > previewPagesRef.current) {
          previewPagesRef.current = result.previewPages;
          setTranslationRevision(Date.now());
          setTranslatedPdfUrl(`${result.previewUrl}?revision=${result.previewPages}`);
          setSelectedMode(result.mode);
          setPdfViewMode((current) => pendingViewModeRef.current ?? (current === "source" ? "split" : current));
          pendingViewModeRef.current = null;
        }
        if (result.state === "ready" && result.url) {
          const completedMode = result.mode ?? pendingTranslationModeRef.current ?? "local";
          setTranslationRevision(Date.now());
          setTranslatedPdfUrl(result.url);
          setPdfViewMode((current) => pendingViewModeRef.current ?? current);
          pendingViewModeRef.current = null;
          setSelectedMode(completedMode);
          setGeneratedModes((current) => ({ ...current, [completedMode]: true }));
          stableTranslationRef.current = { mode: completedMode, url: result.url };
          previewPagesRef.current = 0;
          pendingTranslationModeRef.current = null;
          setTranslatingPdf(false);
          router.refresh();
        } else if (result.state === "cancelled") {
          setTranslatingPdf(false);
          previewPagesRef.current = 0;
        } else if (result.state === "error" || result.state === "idle") {
          setTranslateError(result.error || "翻译任务已中断，请重试");
          setTranslatingPdf(false);
        }
      }).catch((error) => {
        setTranslateError(error instanceof Error ? error.message : "读取翻译进度失败");
        setTranslatingPdf(false);
      });
    }, 1200);
    return () => window.clearInterval(timer);
  }, [translatingPdf, paper.id, router]);

  // 加载 PDF 文档
  useEffect(() => {
    if (!paper.pdf_source) {
      setLoading(false);
      setError("该论文没有 PDF 来源");
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    (async () => {
      try {
        const task = getDocument({ url: paper.pdf_source! });
        const doc = await task.promise;
        if (cancelled) {
          await doc.destroy();
          return;
        }
        const firstPage = await doc.getPage(1);
        const viewport = firstPage.getViewport({ scale: 1 });
        setPageSize({ width: viewport.width, height: viewport.height });
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setPage((current) =>
          Math.min(Math.max(current, 1), doc.numPages),
        );
      } catch (err) {
        console.error("加载 PDF 失败", err);
        if (!cancelled) setError("PDF 加载失败");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [paper.pdf_source]);

  const onPageRendered = useCallback((container: HTMLDivElement, textContainer: HTMLDivElement, pageNumber: number) => {
    renderHighlightOverlays(container, highlights, pageNumber);
    scheduleIdle(() => void ensureImageRegions(pageNumber, "source"));
    if ((focusText || focusPosition) && pageNumber === initialPage) {
      const position = focusPosition?.page === pageNumber && focusPosition.rects.length
        ? focusPosition : focusText ? findQuotePosition(textContainer, container, focusText, pageNumber) : null;
      if (position) {
        renderPositionOverlay(container, position, "rgba(250, 204, 21, 0.55)");
        setLocatedFocusPosition((previous) => JSON.stringify(previous) === JSON.stringify(position) ? previous : position);
        requestAnimationFrame(() => scrollToPosition(scrollRef.current, container, position));
        const translatedLayer = translatedScrollRef.current?.querySelector<HTMLDivElement>(`[data-pdf-page="${pageNumber}"] > div`);
        if (translatedLayer) requestAnimationFrame(() => scrollToPosition(translatedScrollRef.current, translatedLayer, position));
      }
      setSourceLocated(Boolean(position));
    }
    const pending = pendingHighlightRef.current;
    if (pending?.page === pageNumber) {
      pendingHighlightRef.current = null;
      requestAnimationFrame(() => scrollToPosition(scrollRef.current, container, pending.position ?? { page: pageNumber, rects: [] }));
    }
  }, [highlights, focusText, focusPosition, initialPage, ensureImageRegions]);

  const onTranslatedPageRendered = useCallback((container: HTMLDivElement, _textContainer: HTMLDivElement, pageNumber: number) => {
    renderHighlightOverlays(container, highlights, pageNumber);
    scheduleIdle(() => void ensureImageRegions(pageNumber, "translated"));
    const position = focusPosition ?? locatedFocusPosition;
    if (position?.page === pageNumber && pageNumber === initialPage) renderPositionOverlay(container, position, "rgba(250, 204, 21, 0.55)");
  }, [highlights, focusPosition, locatedFocusPosition, initialPage, ensureImageRegions]);

  const handleTranslatedDocument = useCallback((document: PDFDocumentProxy | null) => setTranslatedDoc(document), []);

  useEffect(() => {
    if (!pdfDoc) return;
    requestAnimationFrame(() => scrollToPage(initialPage));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfDoc]);

  function scrollToPage(nextPage: number) {
    for (const root of [scrollRef.current, translatedScrollRef.current]) {
      const target = root?.querySelector<HTMLElement>(`[data-pdf-page="${nextPage}"]`);
      if (target && root) {
        root.scrollTop += target.getBoundingClientRect().top - root.getBoundingClientRect().top - 24;
      }
    }
    setPage(nextPage);
  }

  function processPdfScroll(origin: PdfSurface) {
    const source = origin === "source" ? scrollRef.current : translatedScrollRef.current;
    const target = origin === "source" ? translatedScrollRef.current : scrollRef.current;
    if (!source) return;
    const expected = syncedScrollRef.current[origin];
    if (Math.abs(source.scrollTop - expected.top) < 1 && Math.abs(source.scrollLeft - expected.left) < 1) return;
    if (target && pdfViewMode === "split") {
      const next = synchronizedPosition(source, target);
      syncedScrollRef.current[origin === "source" ? "translated" : "source"] = next;
      target.scrollTop = next.top;
      target.scrollLeft = next.left;
    }
    const midpoint = source.getBoundingClientRect().top + source.clientHeight * 0.4;
    const visiblePage = Array.from(source.querySelectorAll<HTMLElement>("[data-pdf-page]")).find((element) => element.getBoundingClientRect().bottom > midpoint);
    const current = Number(visiblePage?.dataset.pdfPage);
    if (current && current !== page) setPage(current);
  }

  function handlePdfScroll(origin: PdfSurface) {
    if (scrollFrameRef.current[origin] !== null) return;
    scrollFrameRef.current[origin] = requestAnimationFrame(() => {
      scrollFrameRef.current[origin] = null;
      processPdfScroll(origin);
    });
  }

  const handlePdfZoomWheel = useCallback((event: WheelEvent) => {
    // Browsers expose a trackpad pinch as a wheel event with ctrlKey set.
    // Keep ordinary two-finger scrolling untouched.
    if (!event.ctrlKey) return;
    event.preventDefault();
    userZoomedRef.current = true;

    const root = event.currentTarget as HTMLDivElement;
    const bounds = root.getBoundingClientRect();
    const pointerX = event.clientX - bounds.left;
    const pointerY = event.clientY - bounds.top;
    const anchorX = (root.scrollLeft + pointerX) / Math.max(1, root.scrollWidth);
    const anchorY = (root.scrollTop + pointerY) / Math.max(1, root.scrollHeight);
    const sensitivity = event.deltaMode === 1 ? 0.04 : 0.002;
    const current = pendingZoomScaleRef.current ?? scaleRef.current;
    pendingZoomScaleRef.current = Math.round(Math.max(0.1, Math.min(3, current * Math.exp(-event.deltaY * sensitivity))) * 1000) / 1000;
    zoomAnchorRef.current = { root, x: anchorX, y: anchorY, pointerX, pointerY };
    if (zoomFrameRef.current !== null) return;
    zoomFrameRef.current = requestAnimationFrame(() => {
      zoomFrameRef.current = null;
      const next = pendingZoomScaleRef.current;
      pendingZoomScaleRef.current = null;
      if (next !== null) setScale(next);
      requestAnimationFrame(() => {
        const anchor = zoomAnchorRef.current;
        if (!anchor) return;
        anchor.root.scrollLeft = anchor.x * anchor.root.scrollWidth - anchor.pointerX;
        anchor.root.scrollTop = anchor.y * anchor.root.scrollHeight - anchor.pointerY;
      });
    });
  }, []);

  useEffect(() => {
    const roots = [scrollRef.current, translatedScrollRef.current].filter(
      (root): root is HTMLDivElement => Boolean(root),
    );
    for (const root of roots) root.addEventListener("wheel", handlePdfZoomWheel, { passive: false });
    return () => {
      for (const root of roots) root.removeEventListener("wheel", handlePdfZoomWheel);
    };
  }, [handlePdfZoomWheel, pdfViewMode, translatedPdfUrl]);

  const alignTranslatedScroll = useCallback(() => {
    const source = scrollRef.current;
    const translated = translatedScrollRef.current;
    if (!source || !translated) return;
    const next = synchronizedPosition(source, translated);
    syncedScrollRef.current.translated = next;
    translated.scrollTop = next.top;
    translated.scrollLeft = next.left;
  }, []);

  useEffect(() => {
    if (pdfViewMode === "split") requestAnimationFrame(alignTranslatedScroll);
  }, [pdfViewMode, alignTranslatedScroll]);

  function handleMouseUp(event: React.MouseEvent<HTMLDivElement>, pageNumber: number) {
    if (coverMode) return;
    pageLayerRef.current = event.currentTarget;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.toString().trim()) {
      setSelection(null);
      return;
    }

    const range = sel.getRangeAt(0);
    const container = event.currentTarget;
    if (!container || !container.contains(range.commonAncestorContainer)) {
      setSelection(null);
      return;
    }

    const text = sel.toString().trim();
    const rects = Array.from(range.getClientRects()).map((rect) => ({
      x: clamp01((rect.left - container.getBoundingClientRect().left) / container.offsetWidth),
      y: clamp01((rect.top - container.getBoundingClientRect().top) / container.offsetHeight),
      width: clamp01(rect.width / container.offsetWidth),
      height: clamp01(rect.height / container.offsetHeight),
    }));

    const bounds = range.getBoundingClientRect();
    setSelection({
      text,
      page: pageNumber,
      position: { page: pageNumber, rects },
      x: bounds.left,
      y: bounds.top,
    });
  }

  async function selectPdfViewMode(mode: PdfViewMode) {
    if (mode === "source") {
      pendingViewModeRef.current = null;
      setPdfViewMode("source");
      return;
    }
    if (translatedPdfUrl) {
      setPdfViewMode(mode);
      return;
    }
    pendingViewModeRef.current = mode;
    setTranslateError(null);
    try {
      const result = await startTranslatePdfAction(paper.id, { mode: defaultTranslationMode });
      setTranslationStatus(result);
      if (result.state === "ready" && result.url) {
        setTranslatedPdfUrl(result.url);
        setPdfViewMode(mode);
        pendingViewModeRef.current = null;
        const completedMode = result.mode ?? defaultTranslationMode;
        setSelectedMode(completedMode);
        setGeneratedModes((current) => ({ ...current, [completedMode]: true }));
        stableTranslationRef.current = { mode: completedMode, url: result.url };
      } else if (result.state === "running") {
        pendingTranslationModeRef.current = defaultTranslationMode;
        setTranslatingPdf(true);
      } else if (result.state === "error") {
        setTranslateError(result.error || "生成双语 PDF 失败");
      }
    } catch (error) {
      setTranslateError(error instanceof Error ? error.message : "生成双语 PDF 失败");
    }
  }

  function cyclePdfViewMode() {
    const nextMode: PdfViewMode = pdfViewMode === "source"
      ? "translated"
      : pdfViewMode === "translated" ? "split" : "source";
    void selectPdfViewMode(nextMode);
  }

  async function replaceTranslation(mode: TranslationMode) {
    if (translatingPdf) {
      const activeMode = translationStatus?.mode ?? pendingTranslationModeRef.current;
      if (activeMode === mode) return;
      await cancelTranslatePdfAction(paper.id);
      setTranslatingPdf(false);
      previewPagesRef.current = 0;
    }
    if (mode === selectedMode && translatedPdfUrl) {
      if (pdfViewMode === "source") setPdfViewMode("split");
      return;
    }
    setTranslateError(null);
    const usesSavedTranslation = generatedModes[mode];
    if (usesSavedTranslation) setSwitchingMode(mode);
    else setTranslatingPdf(true);
    pendingTranslationModeRef.current = mode;
    try {
      const result = await startTranslatePdfAction(paper.id, { mode });
      setTranslationStatus(result);
      if (result.state !== "running") {
        setTranslatingPdf(false);
        setSwitchingMode(null);
        if (result.state === "ready" && result.url) {
          setTranslatedPdfUrl(result.url);
          if (pdfViewMode === "source") setPdfViewMode("split");
          setSelectedMode(mode);
          setGeneratedModes((current) => ({ ...current, [mode]: true }));
          stableTranslationRef.current = { mode, url: result.url };
          pendingTranslationModeRef.current = null;
          router.refresh();
        }
        else setTranslateError(result.error || "无法开始翻译");
      } else {
        setSwitchingMode(null);
        setTranslatingPdf(true);
      }
    } catch (err) {
      setTranslatingPdf(false);
      setSwitchingMode(null);
      setTranslateError(err instanceof Error ? err.message : "无法开始翻译");
    }
  }

  async function cancelTranslation() {
    try {
      const result = await cancelTranslatePdfAction(paper.id);
      setTranslationStatus(result);
      setTranslatingPdf(false);
      setSwitchingMode(null);
      setTranslateError(null);
      pendingTranslationModeRef.current = null;
      pendingViewModeRef.current = null;
      previewPagesRef.current = 0;
      const stable = stableTranslationRef.current;
      setTranslatedPdfUrl(stable.url);
      setSelectedMode(stable.mode);
      if (!stable.url && pdfViewMode !== "source") setPdfViewMode("source");
    } catch (error) {
      setTranslateError(error instanceof Error ? error.message : "无法中止翻译");
    }
  }

  function coverPoint(event: React.PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: clamp01((event.clientX - rect.left) / rect.width), y: clamp01((event.clientY - rect.top) / rect.height) };
  }

  async function renderImagePreview(region: CoverRect, regionIndex: number, pageNumber: number, surface: PdfSurface, request: number): Promise<void> {
    const pdfDocument = surface === "source" ? pdfDocRef.current : translatedDocRef.current;
    if (!pdfDocument) return;
    try {
      const pdfPage = await pdfDocument.getPage(pageNumber);
      const baseViewport = pdfPage.getViewport({ scale: 1 });
      const highScale = Math.min(4, 3200 / Math.max(baseViewport.width, baseViewport.height));
      const viewport = pdfPage.getViewport({ scale: highScale });
      const pageCanvas = window.document.createElement("canvas");
      pageCanvas.width = Math.max(1, Math.round(viewport.width));
      pageCanvas.height = Math.max(1, Math.round(viewport.height));
      const pageContext = pageCanvas.getContext("2d");
      if (!pageContext) return;
      await pdfPage.render({ canvasContext: pageContext, viewport, background: "rgb(255, 255, 255)" }).promise;
      if (imagePreviewRequestRef.current !== request) return;
      const highX = Math.max(0, Math.round(region.x * pageCanvas.width));
      const highY = Math.max(0, Math.round(region.y * pageCanvas.height));
      const highWidth = Math.max(1, Math.min(pageCanvas.width - highX, Math.round(region.width * pageCanvas.width)));
      const highHeight = Math.max(1, Math.min(pageCanvas.height - highY, Math.round(region.height * pageCanvas.height)));
      const highRatio = Math.min(2400 / highWidth, 2400 / highHeight, 1);
      const highOutput = window.document.createElement("canvas");
      highOutput.width = Math.max(1, Math.round(highWidth * highRatio));
      highOutput.height = Math.max(1, Math.round(highHeight * highRatio));
      highOutput.getContext("2d")?.drawImage(pageCanvas, highX, highY, highWidth, highHeight, 0, 0, highOutput.width, highOutput.height);
      setImagePreview({ src: highOutput.toDataURL("image/png"), page: pageNumber, surface, width: highOutput.width, height: highOutput.height, region, regionIndex });
    } finally {
      if (imagePreviewRequestRef.current === request) setImagePreviewLoading(false);
    }
  }

  function openImagePreview(pageElement: HTMLElement, region: CoverRect, regionIndex: number, pageNumber: number, surface: PdfSurface) {
    if (coverMode) return;
    const request = ++imagePreviewRequestRef.current;
    const canvas = pageElement.querySelector("canvas");
    if (!canvas) return;
    window.getSelection()?.removeAllRanges();
    setSelection(null);
    const sourceX = Math.max(0, Math.round(region.x * canvas.width));
    const sourceY = Math.max(0, Math.round(region.y * canvas.height));
    const sourceWidth = Math.max(1, Math.min(canvas.width - sourceX, Math.round(region.width * canvas.width)));
    const sourceHeight = Math.max(1, Math.min(canvas.height - sourceY, Math.round(region.height * canvas.height)));
    const ratio = Math.min(2400 / sourceWidth, 2400 / sourceHeight, 1);
    const output = window.document.createElement("canvas");
    output.width = Math.max(1, Math.round(sourceWidth * ratio));
    output.height = Math.max(1, Math.round(sourceHeight * ratio));
    const context = output.getContext("2d");
    if (!context) return;
    context.fillStyle = "white";
    context.fillRect(0, 0, output.width, output.height);
    context.drawImage(canvas, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, output.width, output.height);
    setImagePreview({ src: output.toDataURL("image/png"), page: pageNumber, surface, width: output.width, height: output.height, region, regionIndex });
    setImagePreviewLoading(true);
    void renderImagePreview(region, regionIndex, pageNumber, surface, request).catch(() => {
      if (imagePreviewRequestRef.current === request) setImagePreviewLoading(false);
    });
  }

  async function navigateImagePreview(direction: -1 | 1) {
    const current = imagePreview;
    if (!current || imagePreviewLoading) return;
    const pdfDocument = current.surface === "source" ? pdfDocRef.current : translatedDocRef.current;
    if (!pdfDocument) return;
    setImagePreviewLoading(true);
    let targetPage = current.page;
    let targetIndex = current.regionIndex + direction;
    let targetRegion: CoverRect | undefined;
    while (targetPage >= 1 && targetPage <= pdfDocument.numPages) {
      await ensureImageRegions(targetPage, current.surface);
      const regions = imageRegionsRef.current.get(`${current.surface}:${targetPage}`) ?? [];
      if (direction === 1) {
        if (targetIndex < regions.length) targetRegion = regions[targetIndex];
        else { targetPage += 1; targetIndex = 0; }
      } else {
        if (targetIndex >= 0 && targetIndex < regions.length) targetRegion = regions[targetIndex];
        else {
          targetPage -= 1;
          if (targetPage >= 1) {
            await ensureImageRegions(targetPage, current.surface);
            targetIndex = (imageRegionsRef.current.get(`${current.surface}:${targetPage}`) ?? []).length - 1;
          }
        }
      }
      if (targetRegion) break;
    }
    if (!targetRegion) {
      setImagePreviewLoading(false);
      return;
    }
    const request = ++imagePreviewRequestRef.current;
    await renderImagePreview(targetRegion, targetIndex, targetPage, current.surface, request).catch(() => {
      if (imagePreviewRequestRef.current === request) setImagePreviewLoading(false);
    });
  }

  function imageOverlays(pageNumber: number, surface: PdfSurface) {
    if (coverMode) return null;
    const regions = imageRegionsRef.current.get(`${surface}:${pageNumber}`) ?? [];
    return regions.map((region, index) => (
      <div
        key={`${region.x}:${region.y}:${region.width}:${region.height}`}
        role="button"
        tabIndex={0}
        aria-label={`打开第 ${pageNumber} 页插图大图`}
        title="双击查看大图"
        className="absolute cursor-zoom-in outline-none focus-visible:ring-2 focus-visible:ring-primary"
        style={{
          left: `${region.x * 100}%`,
          top: `${region.y * 100}%`,
          width: `${region.width * 100}%`,
          height: `${region.height * 100}%`,
          zIndex: 8 + regions.length - index,
        }}
        onDoubleClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          const pageElement = event.currentTarget.closest<HTMLElement>("[data-pdf-page]");
          if (pageElement) openImagePreview(pageElement, region, index, pageNumber, surface);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          const pageElement = event.currentTarget.closest<HTMLElement>("[data-pdf-page]");
          if (pageElement) openImagePreview(pageElement, region, index, pageNumber, surface);
        }}
      />
    ));
  }

  function handleCoverPointerDown(event: React.PointerEvent<HTMLDivElement>, pageNumber: number, surface: PdfSurface) {
    if (!coverMode || event.button !== 0) return;
    pageLayerRef.current = event.currentTarget;
    setCoverPage(pageNumber);
    setCoverSurface(surface);
    event.preventDefault();
    window.getSelection()?.removeAllRanges();
    const point = coverPoint(event);
    const hovered = imageRegionsRef.current.get(`${surface}:${pageNumber}`)?.find(region => point.x >= region.x && point.x <= region.x + region.width && point.y >= region.y && point.y <= region.y + region.height);
    if (hovered) {
      setCoverRect(hovered);
      setHoverCoverRect(null);
      setCoverMessage(null);
      return;
    }
    const start = point;
    coverStartRef.current = start;
    setCoverRect({ ...start, width: 0, height: 0 });
    setHoverCoverRect(null);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function coverBounds(start: { x: number; y: number }, end: { x: number; y: number }): CoverRect {
    return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width: Math.abs(start.x - end.x), height: Math.abs(start.y - end.y) };
  }

  function handleCoverPointerMove(event: React.PointerEvent<HTMLDivElement>, pageNumber: number, surface: PdfSurface) {
    if (coverStartRef.current) {
      setCoverRect(coverBounds(coverStartRef.current, coverPoint(event)));
      return;
    }
    if (!coverMode) return;
    const point = coverPoint(event);
    const hovered = imageRegionsRef.current.get(`${surface}:${pageNumber}`)?.find(region => point.x >= region.x && point.x <= region.x + region.width && point.y >= region.y && point.y <= region.y + region.height) ?? null;
    setHoverCoverPage(pageNumber);
    setHoverCoverSurface(surface);
    setHoverCoverRect(previous => previous === hovered ? previous : hovered);
  }

  function handleCoverPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const start = coverStartRef.current;
    if (!start) return;
    coverStartRef.current = null;
    const bounds = coverBounds(start, coverPoint(event));
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (bounds.width < 0.04 || bounds.height < 0.04) {
      setCoverRect(null);
      setCoverMessage("请拖动框选较大的插图区域");
      return;
    }
    setCoverRect(bounds);
    setCoverMessage(null);
  }

  function cancelCoverPointer(event: React.PointerEvent<HTMLDivElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    coverStartRef.current = null;
  }

  function startCoverAdjustment(event: React.PointerEvent<HTMLDivElement>, handle: "move" | "nw" | "ne" | "sw" | "se") {
    if (!coverRect || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const pageElement = event.currentTarget.closest<HTMLElement>("[data-pdf-page]");
    if (!pageElement) return;
    coverAdjustRef.current = { handle, rect: coverRect, startX: event.clientX, startY: event.clientY, pageWidth: pageElement.clientWidth, pageHeight: pageElement.clientHeight, capture: event.currentTarget };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveCoverAdjustment(event: React.PointerEvent<HTMLDivElement>) {
    const adjustment = coverAdjustRef.current;
    if (!adjustment) return;
    event.preventDefault();
    const dx = (event.clientX - adjustment.startX) / adjustment.pageWidth;
    const dy = (event.clientY - adjustment.startY) / adjustment.pageHeight;
    const original = adjustment.rect;
    if (adjustment.handle === "move") {
      setCoverRect({ ...original, x: Math.max(0, Math.min(1 - original.width, original.x + dx)), y: Math.max(0, Math.min(1 - original.height, original.y + dy)) });
      return;
    }
    let left = original.x;
    let top = original.y;
    let right = original.x + original.width;
    let bottom = original.y + original.height;
    if (adjustment.handle.includes("w")) left = Math.max(0, Math.min(right - 0.04, left + dx));
    else right = Math.min(1, Math.max(left + 0.04, right + dx));
    if (adjustment.handle.includes("n")) top = Math.max(0, Math.min(bottom - 0.04, top + dy));
    else bottom = Math.min(1, Math.max(top + 0.04, bottom + dy));
    setCoverRect({ x: left, y: top, width: right - left, height: bottom - top });
  }

  function endCoverAdjustment(event: React.PointerEvent<HTMLDivElement>) {
    const adjustment = coverAdjustRef.current;
    if (!adjustment) return;
    if (adjustment.capture.hasPointerCapture(event.pointerId)) adjustment.capture.releasePointerCapture(event.pointerId);
    coverAdjustRef.current = null;
  }

  async function confirmCoverSelection() {
    const bounds = coverRect;
    if (!bounds || coverPage === null) return;
    const pageLayer = (coverSurface === "source" ? scrollRef.current : translatedScrollRef.current)?.querySelector<HTMLDivElement>(`[data-pdf-page="${coverPage}"] > div`);
    if (!pageLayer) { setCoverMessage("请回到框选的 PDF 页面后确认"); return; }
    pageLayerRef.current = pageLayer;
    const canvas = pageLayerRef.current?.querySelector("canvas");
    if (!canvas) { setCoverMessage("选区页面尚未渲染完成，请稍后确认"); return; }
    const sourceWidth = Math.max(1, Math.round(bounds.width * canvas.width));
    const sourceHeight = Math.max(1, Math.round(bounds.height * canvas.height));
    const ratio = Math.min(960 / sourceWidth, 540 / sourceHeight, 1);
    const output = document.createElement("canvas");
    output.width = Math.max(1, Math.round(sourceWidth * ratio));
    output.height = Math.max(1, Math.round(sourceHeight * ratio));
    output.getContext("2d")?.drawImage(canvas, Math.round(bounds.x * canvas.width), Math.round(bounds.y * canvas.height), sourceWidth, sourceHeight, 0, 0, output.width, output.height);
    setCoverSaving(true);
    setCoverMessage(null);
    try {
      await setPaperCoverAction(paper.id, output.toDataURL("image/webp", 0.78));
      setCoverMode(false);
      setCoverRect(null);
      setCoverPage(null);
      setHoverCoverRect(null);
      setCoverMessage("封面已更新");
      router.refresh();
    } catch (error) {
      setCoverMessage(error instanceof Error ? error.message : "保存封面失败");
    } finally {
      setCoverSaving(false);
    }
  }

  function coverOverlay(pageNumber: number, surface: PdfSurface) {
    if (!coverMode) return null;
    return <>
      {hoverCoverRect && hoverCoverPage === pageNumber && hoverCoverSurface === surface && (!coverRect || coverPage !== pageNumber || coverSurface !== surface) &&
        <div aria-hidden="true" className="pointer-events-none absolute border-2 border-primary/70 bg-primary/10" style={{ left: `${hoverCoverRect.x * 100}%`, top: `${hoverCoverRect.y * 100}%`, width: `${hoverCoverRect.width * 100}%`, height: `${hoverCoverRect.height * 100}%` }} />}
      {coverRect && coverPage === pageNumber && coverSurface === surface &&
        <div role="group" aria-label="封面框选区域" onPointerDown={event => startCoverAdjustment(event, "move")} onPointerMove={moveCoverAdjustment} onPointerUp={endCoverAdjustment} onPointerCancel={endCoverAdjustment} className="absolute z-10 cursor-move touch-none border-2 border-primary bg-primary/10" style={{ left: `${coverRect.x * 100}%`, top: `${coverRect.y * 100}%`, width: `${coverRect.width * 100}%`, height: `${coverRect.height * 100}%` }}>
          <div className={`absolute -top-10 z-30 flex gap-1 whitespace-nowrap rounded-md border bg-background p-1 shadow-lg ${coverRect.x > 0.5 ? "right-0" : "left-0"}`} onPointerDown={event => event.stopPropagation()} onPointerMove={event => event.stopPropagation()} onPointerUp={event => event.stopPropagation()}>
            <Button size="sm" variant="ghost" disabled={coverSaving} onClick={() => { coverStartRef.current = null; coverAdjustRef.current = null; setCoverMode(false); setCoverRect(null); setCoverPage(null); setHoverCoverRect(null); setCoverMessage(null); }}>取消</Button>
            <Button size="sm" disabled={coverRect.width < 0.04 || coverRect.height < 0.04 || coverSaving} onClick={() => void confirmCoverSelection()}>确定封面</Button>
          </div>
          {(["nw", "ne", "sw", "se"] as const).map(handle => <div key={handle} onPointerDown={event => startCoverAdjustment(event, handle)} aria-label={`调整封面选区${handle}`} className={`absolute h-3 w-3 rounded-sm border border-primary bg-background shadow-sm ${handle === "nw" ? "-left-1.5 -top-1.5 cursor-nwse-resize" : handle === "ne" ? "-right-1.5 -top-1.5 cursor-nesw-resize" : handle === "sw" ? "-bottom-1.5 -left-1.5 cursor-nesw-resize" : "-bottom-1.5 -right-1.5 cursor-nwse-resize"}`} />)}
        </div>}
    </>;
  }

  function clearSelection() {
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  }

  async function handleHighlight() {
    if (!selection) return;
    const created = await createHighlightAction({
      paper_id: paper.id,
      text: selection.text,
      page: selection.page,
      position: selection.position,
    });
    setHighlights((prev) => [...prev, created]);
    clearSelection();
  }

  function handleNote() {
    if (!selection) return;
    setNoteTarget(selection);
    setNoteText("");
    clearSelection();
  }

  async function saveNote() {
    if (!noteTarget) return;
    const created = await createHighlightAction({
      paper_id: paper.id,
      text: noteTarget.text,
      page: noteTarget.page,
      position: noteTarget.position,
      note: noteText,
    });
    setHighlights((prev) => [...prev, created]);
    setNoteTarget(null);
  }

  async function handleMakeCard() {
    if (!selection) return;
    const source = { text: selection.text, page: selection.page, position: selection.position };
    setCardSource(source);
    setCardTitle("");
    setCardContent("");
    clearSelection();
  }

  async function generateCardDraft() {
    if (!cardSource) return;
    setCardLoading(true);
    try {
      const draft = await generateCardDraftAction(cardSource.text);
      setCardTitle(draft.title);
      setCardContent(draft.content);
    } catch (err) {
      console.error("生成卡片草稿失败", err);
    } finally {
      setCardLoading(false);
    }
  }

  async function saveCard() {
    if (!cardSource) return;
    const { highlightId } = await createCardFromSelectionAction({
      title: cardTitle.trim() || "未命名卡片",
      content: cardContent,
      paper_id: paper.id,
      source_text: cardSource.text,
      source_page: cardSource.page,
      tags: [],
      project_ids: [],
    }, cardSource.position);
    setHighlights((prev) => [...prev, {
      id: highlightId,
      paper_id: paper.id,
      text: cardSource.text,
      page: cardSource.page,
      position: cardSource.position,
      note: null,
      created_at: new Date().toISOString(),
    }]);
    setCardSource(null);
  }

  function jumpToHighlight(highlight: Highlight) {
    pendingHighlightRef.current = highlight;
    scrollToPage(highlight.page);
    const layer = scrollRef.current?.querySelector<HTMLDivElement>(`[data-pdf-page="${highlight.page}"] > div`);
    if (layer && highlight.position) scrollToPosition(scrollRef.current, layer, highlight.position);
    const translatedLayer = translatedScrollRef.current?.querySelector<HTMLDivElement>(`[data-pdf-page="${highlight.page}"] > div`);
    if (translatedLayer && highlight.position) scrollToPosition(translatedScrollRef.current, translatedLayer, highlight.position);
  }

  // 初始跳转到指定 Highlight
  useEffect(() => {
    if (!initialHighlightId) return;
    const target = highlights.find((h) => h.id === initialHighlightId);
    if (target) jumpToHighlight(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialHighlightId]);

  if (!paper.pdf_source) {
    return <MissingPdfState paper={paper} />;
  }

  const activeTranslationMode = translationStatus?.mode ?? pendingTranslationModeRef.current;
  const modeIsTranslating = (mode: TranslationMode) => translatingPdf && activeTranslationMode === mode;

  return (
    <div className="flex h-full flex-col xl:flex-row">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between border-b">
          <PDFToolbar page={page} numPages={numPages} onPageChange={scrollToPage} scale={scale} onScaleChange={(next) => { userZoomedRef.current = true; setScale(next); }} />
          {(detailMode || compact) && <div className="ml-auto flex shrink-0 items-center gap-1 pr-2">
            <div className="flex overflow-hidden rounded-md border bg-background shadow-sm" role="group" aria-label="PDF 显示方式">
              <Button
                className={`h-9 rounded-none border-0 px-2 text-xs shadow-none ${translatingPdf ? "min-w-[92px] text-destructive hover:text-destructive" : "min-w-[70px]"}`}
                size="sm"
                variant="ghost"
                disabled={switchingMode !== null}
                aria-label={translatingPdf ? "停止翻译" : `当前${pdfViewMode === "source" ? "只显示原文" : pdfViewMode === "translated" ? "只显示译文" : "同时显示原文和译文"}，点击切换`}
                title={translatingPdf ? `停止${translationModeLabel(activeTranslationMode)}（${translationStatus?.progress ?? 0}%）` : `当前：${pdfViewMode === "source" ? "原文" : pdfViewMode === "translated" ? "译文" : "对照"}；点击切换`}
                onClick={translatingPdf ? () => void cancelTranslation() : cyclePdfViewMode}
              >
                {translatingPdf ? <Square className="h-3.5 w-3.5 fill-current" /> : pdfViewMode === "source" ? <FileText className="h-3.5 w-3.5" /> : pdfViewMode === "translated" ? <Languages className="h-3.5 w-3.5" /> : <Columns2 className="h-3.5 w-3.5" />}
                {translatingPdf ? "停止翻译" : pdfViewMode === "source" ? "原文" : pdfViewMode === "translated" ? "译文" : "对照"}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button className="h-9 w-6 rounded-none border-0 border-l px-0 shadow-none" size="icon" variant="ghost" disabled={switchingMode !== null} aria-label="选择翻译方式" title={translatingPdf ? "切换翻译方式" : "选择翻译方式"}><ChevronDown className="h-3.5 w-3.5" /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-72">
                  <DropdownMenuItem disabled={modeIsTranslating("hunyuan")} className={`items-start py-2.5 ${modeIsTranslating("hunyuan") || (!translatingPdf && selectedMode === "hunyuan") ? "bg-primary/10 focus:bg-primary/15" : ""}`} onSelect={() => void replaceTranslation("hunyuan")}>
                    <span className="min-w-0 flex-1"><span className={`block font-medium ${modeIsTranslating("hunyuan") || (!translatingPdf && selectedMode === "hunyuan") ? "text-primary" : ""}`}>混元API翻译</span><span className="block text-xs leading-relaxed text-muted-foreground">耗时5分钟左右，耗费约0.3元</span></span>
                    {modeIsTranslating("hunyuan")
                      ? <span className="mt-0.5 flex shrink-0 items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground"><LoaderCircle className="h-3 w-3 animate-spin" />翻译中 {translationStatus?.progress ?? 0}%</span>
                      : generatedModes.hunyuan && (selectedMode === "hunyuan"
                      ? <span className="mt-0.5 flex shrink-0 items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground"><Check className="h-3 w-3" />当前</span>
                      : <span className="mt-0.5 shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">已生成</span>)}
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={!localTranslationEnabled || modeIsTranslating("local")} className={`items-start py-2.5 ${modeIsTranslating("local") || (!translatingPdf && selectedMode === "local") ? "bg-primary/10 focus:bg-primary/15" : ""}`} onSelect={() => void replaceTranslation("local")}>
                    <span className="min-w-0 flex-1"><span className={`block font-medium ${modeIsTranslating("local") || (!translatingPdf && selectedMode === "local") ? "text-primary" : ""}`}>本地Qwen翻译</span><span className="block text-xs leading-relaxed text-muted-foreground">{localTranslationEnabled ? "耗时20分钟左右，免费" : "仅本机开发环境可用"}</span></span>
                    {modeIsTranslating("local")
                      ? <span className="mt-0.5 flex shrink-0 items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground"><LoaderCircle className="h-3 w-3 animate-spin" />翻译中 {translationStatus?.progress ?? 0}%</span>
                      : generatedModes.local && (selectedMode === "local"
                      ? <span className="mt-0.5 flex shrink-0 items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground"><Check className="h-3 w-3" />当前</span>
                      : <span className="mt-0.5 shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">已生成</span>)}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {detailMode && <Button size="icon" variant={showHighlights ? "secondary" : "ghost"} aria-label={`Highlights（${highlights.length}）`} title={`Highlights（${highlights.length}）`} onClick={() => setShowHighlights((current) => !current)}><Highlighter className="h-4 w-4" /></Button>}
          </div>}
        </div>
        {coverMode && <div className="flex items-center gap-2 border-b bg-muted/30 px-3 py-1.5 text-xs text-muted-foreground">
          <span className="min-w-0 flex-1">{coverSaving ? "封面保存中…" : coverRect ? "拖动选区可移动，拖动四角可调整大小；在选区旁确认" : "在任一侧 PDF 悬浮图片并点击，或拖动框选区域"}</span>
          {!coverRect && <Button size="sm" variant="ghost" disabled={coverSaving} onClick={() => { coverStartRef.current = null; setCoverMode(false); setHoverCoverRect(null); setCoverMessage(null); }}>取消</Button>}
        </div>}
        {coverMessage && <p role="status" className="border-b px-3 py-1.5 text-xs text-muted-foreground">{coverMessage}</p>}
        {translatingPdf && <div role="status" className="border-b px-3 py-1.5 text-xs text-muted-foreground">
          <span>{translationModeLabel(activeTranslationMode)} · {translationStageLabel(translationStatus?.stage)}{translationStatus?.current !== null && translationStatus?.total ? ` ${translationStatus?.current}/${translationStatus?.total}` : ""} · {translationStatus?.progress ?? 0}%{translationStatus?.previewPages ? ` · 已可查看 ${translationStatus.previewPages} 页` : ""}</span>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-all" style={{ width: `${translationStatus?.progress ?? 0}%` }} /></div>
        </div>}
        {translateError && <p role="alert" className="border-b px-3 py-1.5 text-xs text-destructive">{translateError}</p>}
        {compact && sourceLocated === false && page === initialPage && (
          <p className="border-b bg-amber-50 px-4 py-2 text-xs text-amber-900">
            已打开来源页，但无法在 PDF 文本层精确找到这段引文。
          </p>
        )}

        <div className="relative flex min-h-0 flex-1 gap-2 bg-muted/20">
        {switchingMode && <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-background/35 backdrop-blur-[1px]">
          <div className="flex items-center gap-2 rounded-full border bg-background/95 px-4 py-2 text-sm text-muted-foreground shadow-sm"><LoaderCircle className="h-4 w-4 animate-spin text-primary" /><span>正在切换译文…</span></div>
        </div>}
        <PaperNavigator document={pdfDoc} paperId={paper.id} title={paper.chinese_title || paper.title} page={page} savedFramework={paper.ai_values.__paper_framework_source === paper.pdf_source && paper.ai_values.__paper_framework_version === "3" && typeof paper.ai_values.__paper_framework === "string" ? paper.ai_values.__paper_framework : undefined} onNavigate={({ page: nextPage, top, title: headingTitle }) => {
          scrollToPage(nextPage);
          for (const root of [scrollRef.current, translatedScrollRef.current]) {
            const target = root?.querySelector<HTMLElement>(`[data-pdf-page="${nextPage}"]`);
            if (root && target) root.scrollTop += top * target.getBoundingClientRect().height;
          }
          flashNavigatorLocation([scrollRef.current, translatedScrollRef.current], nextPage, top, headingTitle);
        }} />
        <div ref={scrollRef} aria-hidden={pdfViewMode === "translated" || undefined} onScroll={() => handlePdfScroll("source")} className={`min-w-0 flex-1 overflow-auto overscroll-none bg-muted/20 ${pdfViewMode === "translated" ? "hidden" : "block"} ${pdfViewMode === "split" && translatedPdfUrl ? "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden" : ""}`}>
          {loading ? (
            <p className="p-6 text-center text-sm text-muted-foreground">加载原文 PDF…</p>
          ) : error ? (
            <p className="text-center text-muted-foreground">{error}</p>
          ) : pdfDoc ? (
            <div className="flex flex-col gap-6 p-6">
              {Array.from({ length: numPages }, (_, index) => {
                const pageNumber = index + 1;
                return <ContinuousPDFPage
                  key={pageNumber}
                  document={pdfDoc}
                  pageNumber={pageNumber}
                  displayScale={scale}
                  renderScale={renderScale}
                  scrollRoot={scrollRef}
                  baseSize={pageSize}
                  renderVersion={highlights.length}
                  onRendered={onPageRendered}
                  layerProps={{
                    onMouseUp: compact ? undefined : (event) => handleMouseUp(event, pageNumber),
                    onContextMenu: detailMode ? (event) => { event.preventDefault(); pageLayerRef.current = event.currentTarget; setCoverMenu({ x: event.clientX, y: event.clientY }); } : undefined,
                    onPointerDown: (event) => handleCoverPointerDown(event, pageNumber, "source"),
                    onPointerMove: (event) => handleCoverPointerMove(event, pageNumber, "source"),
                    onPointerLeave: () => { if (!coverStartRef.current) { setHoverCoverRect(null); setHoverCoverPage(null); } },
                    onPointerUp: handleCoverPointerUp,
                    onPointerCancel: cancelCoverPointer,
                    className: coverMode ? "cursor-crosshair touch-none" : "",
                  }}
                >
                  {imageOverlays(pageNumber, "source")}
                  {coverOverlay(pageNumber, "source")}
                </ContinuousPDFPage>;
              })}
            </div>
          ) : null}
        </div>
        {translatedPdfUrl && <TranslatedPDFPane hidden={pdfViewMode === "source"} url={translationRevision ? `${translatedPdfUrl}${translatedPdfUrl.includes("?") ? "&" : "?"}revision=${translationRevision}` : translatedPdfUrl} displayScale={scale} renderScale={renderScale} scrollRef={translatedScrollRef} onScroll={() => handlePdfScroll("translated")} onReady={alignTranslatedScroll} onPageRendered={onTranslatedPageRendered} onDocument={handleTranslatedDocument} layerPropsForPage={pageNumber => ({
          onMouseUp: compact ? undefined : event => handleMouseUp(event, pageNumber),
          onPointerDown: event => handleCoverPointerDown(event, pageNumber, "translated"),
          onPointerMove: event => handleCoverPointerMove(event, pageNumber, "translated"),
          onPointerLeave: () => { if (!coverStartRef.current) { setHoverCoverRect(null); setHoverCoverPage(null); } },
          onPointerUp: handleCoverPointerUp,
          onPointerCancel: cancelCoverPointer,
          className: coverMode ? "cursor-crosshair touch-none" : "",
        })} childrenForPage={pageNumber => <>{imageOverlays(pageNumber, "translated")}{coverOverlay(pageNumber, "translated")}</>} />}
        </div>
      </div>

      {coverMenu && <div className="fixed z-50 rounded-md border bg-background p-1 shadow-lg" style={{ left: Math.min(coverMenu.x, window.innerWidth - 170), top: Math.min(coverMenu.y, window.innerHeight - 50) }}>
        <Button size="sm" variant="ghost" onClick={() => { setCoverMode(true); setCoverRect(null); setCoverPage(null); setCoverMenu(null); setCoverMessage(null); }}>进入封面框选</Button>
      </div>}

      <Dialog open={imagePreview !== null} onOpenChange={(open) => {
        if (!open) {
          imagePreviewRequestRef.current += 1;
          setImagePreviewLoading(false);
          setImagePreview(null);
        }
      }}>
        <DialogContent
          className="flex h-[92vh] max-w-[94vw] flex-col gap-3 overflow-hidden p-4"
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") {
              event.preventDefault();
              void navigateImagePreview(-1);
            } else if (event.key === "ArrowRight") {
              event.preventDefault();
              void navigateImagePreview(1);
            }
          }}
        >
          <DialogHeader className="shrink-0 pr-8">
            <DialogTitle>论文插图 · 第 {imagePreview?.page ?? "–"} 页</DialogTitle>
            <p className="text-xs text-muted-foreground">{imagePreview?.surface === "translated" ? "译文 PDF" : "原文 PDF"} · {imagePreview ? `本页第 ${imagePreview.regionIndex + 1} 张 · ${imagePreview.width} × ${imagePreview.height}` : ""}</p>
          </DialogHeader>
          <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto rounded-md bg-muted/40 px-14 py-3">
            {/* The preview is a runtime canvas crop, so next/image cannot optimize or size it ahead of time. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {imagePreview && <img
              src={imagePreview.src}
              alt={`论文第 ${imagePreview.page} 页插图大图`}
              className="max-h-full max-w-full object-contain shadow-sm"
              style={{ width: `min(100%, ${Math.max(imagePreview.width, 960)}px)` }}
            />}
            <Button
              type="button"
              size="icon"
              variant="secondary"
              aria-label="上一张插图"
              title="上一张（←）"
              className="absolute left-3 top-1/2 z-10 -translate-y-1/2 rounded-full shadow-md"
              disabled={imagePreviewLoading || !imagePreview || (imagePreview.page === 1 && imagePreview.regionIndex === 0)}
              onClick={() => void navigateImagePreview(-1)}
            >
              <ChevronLeft className="h-5 w-5" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="secondary"
              aria-label="下一张插图"
              title="下一张（→）"
              className="absolute right-3 top-1/2 z-10 -translate-y-1/2 rounded-full shadow-md"
              disabled={imagePreviewLoading || !imagePreview || (() => {
                if (!imagePreview) return true;
                const currentDocument = imagePreview.surface === "source" ? pdfDocRef.current : translatedDocRef.current;
                const regions = imageRegionsRef.current.get(`${imagePreview.surface}:${imagePreview.page}`) ?? [];
                return imagePreview.page === currentDocument?.numPages && imagePreview.regionIndex >= regions.length - 1;
              })()}
              onClick={() => void navigateImagePreview(1)}
            >
              <ChevronRight className="h-5 w-5" />
            </Button>
            {imagePreviewLoading && <div className="absolute inset-0 z-20 flex items-center justify-center bg-background/50 backdrop-blur-[1px]">
              <div className="flex items-center gap-2 rounded-full border bg-background px-4 py-2 text-sm text-muted-foreground shadow"><LoaderCircle className="h-4 w-4 animate-spin text-primary" />正在加载插图…</div>
            </div>}
          </div>
        </DialogContent>
      </Dialog>

      {!compact && (!detailMode || showHighlights) && <aside className="h-40 shrink-0 overflow-auto border-t p-4 xl:h-auto xl:w-72 xl:border-l xl:border-t-0">
        <h3 className="mb-3 font-semibold">Highlights</h3>
        <HighlightList highlights={highlights} onJump={jumpToHighlight} />
      </aside>}

      {!compact && selection && (
        <SelectionMenu
          x={selection.x}
          y={selection.y - 44}
          onHighlight={handleHighlight}
          onNote={handleNote}
          onMakeCard={handleMakeCard}
        />
      )}

      <Dialog open={noteTarget !== null} onOpenChange={() => setNoteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>添加 Note</DialogTitle>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label>Note</Label>
            <Textarea
              value={noteText}
              onChange={(event) => setNoteText(event.target.value)}
              rows={4}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setNoteTarget(null)}>
              取消
            </Button>
            <Button onClick={saveNote}>保存</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={cardSource !== null} onOpenChange={() => setCardSource(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Make Card</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Button
              variant="outline"
              size="sm"
              onClick={generateCardDraft}
              disabled={cardLoading}
            >
              {cardLoading ? "AI 生成中…" : "AI 生成草稿（1 次调用，可选）"}
            </Button>
            <div className="grid gap-1.5">
              <Label>Title</Label>
              <Input
                value={cardTitle}
                onChange={(event) => setCardTitle(event.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label>Content</Label>
              <Textarea
                value={cardContent}
                onChange={(event) => setCardContent(event.target.value)}
                rows={5}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setCardSource(null)}>
                取消
              </Button>
              <Button onClick={saveCard}>保存卡片</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function renderHighlightOverlays(
  container: HTMLDivElement,
  highlights: Highlight[],
  page: number,
) {
  for (const highlight of highlights) {
    if (highlight.page !== page || !highlight.position) continue;
    renderPositionOverlay(container, highlight.position, "rgba(250, 204, 21, 0.35)");
  }
}

function renderPositionOverlay(
  container: HTMLDivElement,
  position: HighlightPosition,
  color: string,
) {
  for (const rect of position.rects) {
    const div = document.createElement("div");
    div.style.position = "absolute";
    div.style.left = `${rect.x * 100}%`;
    div.style.top = `${rect.y * 100}%`;
    div.style.width = `${rect.width * 100}%`;
    div.style.height = `${rect.height * 100}%`;
    div.style.backgroundColor = color;
    div.style.pointerEvents = "none";
    container.appendChild(div);
  }
}

function findQuotePosition(
  textLayer: HTMLDivElement,
  pageLayer: HTMLDivElement,
  quote: string,
  page: number,
): HighlightPosition | null {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(textLayer, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);

  // PDF.js 会把一行文字拆成多个 span；保留字符到 DOM 位置的映射，
  // 这样旧卡片即使没有保存选区坐标，也能按引用文本重新定位。
  for (const joinWithSpaces of [false, true]) {
    const chars: string[] = [];
    const locations: { node: Text; offset: number }[] = [];
    for (const [index, node] of nodes.entries()) {
      if (joinWithSpaces && index > 0 && chars.length > 0 && !/\s/.test(chars.at(-1)!) && !/^\s/.test(node.data)) {
        chars.push(" ");
        locations.push({ node, offset: 0 });
      }
      for (let offset = 0; offset < node.data.length; offset++) {
        chars.push(node.data[offset]);
        locations.push({ node, offset });
      }
    }

    const normalize = (value: string) => value.replace(/\s+/g, " ").trim().toLocaleLowerCase();
    const target = normalize(quote);
    if (!target) return null;

    let normalized = "";
    const offsets: number[] = [];
    for (let index = 0; index < chars.length; index++) {
      const char = /\s/.test(chars[index]) ? " " : chars[index].toLocaleLowerCase();
      if (char === " " && (normalized.length === 0 || normalized.endsWith(" "))) continue;
      normalized += char;
      offsets.push(index);
    }
    const start = normalized.indexOf(target);
    if (start < 0) continue;
    const first = locations[offsets[start]];
    const last = locations[offsets[start + target.length - 1]];
    if (!first || !last) continue;

    const range = document.createRange();
    range.setStart(first.node, first.offset);
    range.setEnd(last.node, Math.min(last.offset + 1, last.node.length));
    const bounds = pageLayer.getBoundingClientRect();
    const rects = Array.from(range.getClientRects())
      .filter((rect) => rect.width > 0 && rect.height > 0)
      .map((rect) => ({
        x: clamp01((rect.left - bounds.left) / bounds.width),
        y: clamp01((rect.top - bounds.top) / bounds.height),
        width: clamp01(rect.width / bounds.width),
        height: clamp01(rect.height / bounds.height),
      }));
    if (rects.length) return { page, rects };
  }
  return null;
}

function scrollToPosition(
  scrollContainer: HTMLDivElement | null,
  pageLayer: HTMLDivElement,
  position: HighlightPosition,
) {
  if (!scrollContainer) return;
  const rect = position.rects[0];
  if (!rect) return;
  const top = pageLayer.getBoundingClientRect().top
    - scrollContainer.getBoundingClientRect().top
    + scrollContainer.scrollTop
    + rect.y * pageLayer.offsetHeight
    - 80;
  scrollContainer.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
}
