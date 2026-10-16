"use client";

import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode, type RefObject } from "react";
import { TextLayer, type PDFDocumentProxy } from "pdfjs-dist";

const MAX_CANVAS_PIXELS = 16_000_000;

function canvasPixelRatio(width: number, height: number): number {
  const retinaRatio = Math.min(window.devicePixelRatio || 1, 2);
  const safeRatio = Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, width * height));
  return Math.max(1, Math.min(retinaRatio, safeRatio));
}

function isPdfLifecycleError(error: unknown, document: PDFDocumentProxy): boolean {
  if (document.loadingTask.destroyed) return true;
  if (!(error instanceof Error)) return false;
  return error.name === "RenderingCancelledException"
    || error.message.includes("sendWithPromise")
    || error.message.includes("Worker was destroyed")
    || error.message.includes("Transport destroyed");
}

export function ContinuousPDFPage({
  document,
  pageNumber,
  displayScale,
  renderScale,
  scrollRoot,
  baseSize,
  renderVersion = 0,
  onRendered,
  layerProps,
  children,
}: {
  document: PDFDocumentProxy;
  pageNumber: number;
  displayScale: number;
  renderScale: number;
  scrollRoot: RefObject<HTMLDivElement | null>;
  baseSize: { width: number; height: number };
  renderVersion?: number;
  onRendered?: (layer: HTMLDivElement, textLayer: HTMLDivElement, pageNumber: number) => void;
  layerProps?: HTMLAttributes<HTMLDivElement>;
  children?: ReactNode;
}) {
  const layerRef = useRef<HTMLDivElement>(null);
  const [nearby, setNearby] = useState(false);
  const [intrinsicSize, setIntrinsicSize] = useState(baseSize);
  const [paintedScale, setPaintedScale] = useState(renderScale);

  useEffect(() => setIntrinsicSize({ width: baseSize.width, height: baseSize.height }), [baseSize.width, baseSize.height]);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer || !scrollRoot.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => setNearby(entry.isIntersecting),
      // 只提前准备相邻区域，避免对照模式同时渲染两侧过多页面。
      { root: scrollRoot.current, rootMargin: "600px 0px" },
    );
    observer.observe(layer);
    return () => observer.disconnect();
  }, [scrollRoot]);

  useEffect(() => {
    if (!nearby || !layerRef.current) {
      layerRef.current?.replaceChildren();
      return;
    }
    const layer = layerRef.current;
    let cancelled = false;
    let renderTask: ReturnType<Awaited<ReturnType<PDFDocumentProxy["getPage"]>>["render"]> | null = null;
    let textLayer: TextLayer | null = null;
    (async () => {
      try {
        if (cancelled || document.loadingTask.destroyed) return;
        const pdfPage = await document.getPage(pageNumber);
        if (cancelled || document.loadingTask.destroyed) return;
        const baseViewport = pdfPage.getViewport({ scale: 1 });
        const viewport = pdfPage.getViewport({ scale: renderScale });
        // Match Retina displays in both single and split view. Only unusually
        // large pages are reduced to keep a single canvas within a safe size.
        const ratio = canvasPixelRatio(viewport.width, viewport.height);
        const canvas = window.document.createElement("canvas");
        canvas.width = Math.floor(viewport.width * ratio);
        canvas.height = Math.floor(viewport.height * ratio);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        canvas.style.backgroundColor = "white";
        const context = canvas.getContext("2d");
        if (!context) throw new Error("无法创建 PDF 画布");
        context.save();
        context.fillStyle = "white";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.restore();
        renderTask = pdfPage.render({
          canvasContext: context,
          viewport,
          transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
          background: "rgb(255, 255, 255)",
        });
        await renderTask.promise;
        if (cancelled) return;
        const textContainer = window.document.createElement("div");
        textContainer.className = "pdf-text-layer";
        textLayer = new TextLayer({ textContentSource: pdfPage.streamTextContent(), container: textContainer, viewport });
        await textLayer.render();
        if (!cancelled) {
          // Keep the previous bitmap visible while the crisp replacement is
          // rendered off-DOM. This prevents blank flashes after a zoom gesture.
          layer.style.setProperty("--scale-factor", String(viewport.scale));
          layer.replaceChildren(canvas, textContainer);
          setIntrinsicSize({ width: baseViewport.width, height: baseViewport.height });
          setPaintedScale(renderScale);
          onRendered?.(layer, textContainer, pageNumber);
        }
      } catch (error) {
        if (!cancelled && !isPdfLifecycleError(error, document)) {
          console.error("渲染 PDF 页面失败", error);
        }
      }
    })();
    return () => {
      cancelled = true;
      renderTask?.cancel();
      textLayer?.cancel();
    };
  }, [document, pageNumber, renderScale, nearby, renderVersion, onRendered]);

  const previewRatio = displayScale / Math.max(0.01, paintedScale);
  return <div data-pdf-page={pageNumber} className="relative mx-auto shrink-0 overflow-hidden bg-white shadow" style={{ width: intrinsicSize.width * displayScale, height: intrinsicSize.height * displayScale }}>
    <div
      ref={layerRef}
      {...layerProps}
      className={`relative ${layerProps?.className ?? ""}`}
      style={{ ...layerProps?.style, width: intrinsicSize.width * paintedScale, height: intrinsicSize.height * paintedScale, transform: `scale(${previewRatio})`, transformOrigin: "top left", willChange: previewRatio === 1 ? undefined : "transform" }}
    />
    {children}
  </div>;
}
