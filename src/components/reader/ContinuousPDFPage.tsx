"use client";

import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode, type RefObject } from "react";
import { TextLayer, type PDFDocumentProxy } from "pdfjs-dist";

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
  scale,
  scrollRoot,
  baseSize,
  renderVersion = 0,
  onRendered,
  layerProps,
  children,
}: {
  document: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  scrollRoot: RefObject<HTMLDivElement | null>;
  baseSize: { width: number; height: number };
  renderVersion?: number;
  onRendered?: (layer: HTMLDivElement, textLayer: HTMLDivElement, pageNumber: number) => void;
  layerProps?: HTMLAttributes<HTMLDivElement>;
  children?: ReactNode;
}) {
  const layerRef = useRef<HTMLDivElement>(null);
  const [nearby, setNearby] = useState(false);
  const [size, setSize] = useState(baseSize);

  useEffect(() => setSize({ width: baseSize.width, height: baseSize.height }), [baseSize.width, baseSize.height]);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer || !scrollRoot.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => setNearby(entry.isIntersecting),
      { root: scrollRoot.current, rootMargin: "1000px 0px" },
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
        const viewport = pdfPage.getViewport({ scale });
        setSize({ width: viewport.width, height: viewport.height });
        layer.replaceChildren();
        layer.style.setProperty("--scale-factor", String(viewport.scale));
        const ratio = window.devicePixelRatio || 1;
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
        layer.appendChild(canvas);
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
        layer.appendChild(textContainer);
        textLayer = new TextLayer({ textContentSource: pdfPage.streamTextContent(), container: textContainer, viewport });
        await textLayer.render();
        if (!cancelled) onRendered?.(layer, textContainer, pageNumber);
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
  }, [document, pageNumber, scale, nearby, renderVersion, onRendered]);

  return <div data-pdf-page={pageNumber} className="relative mx-auto shrink-0 overflow-hidden bg-white shadow" style={{ width: size.width, height: size.height }}>
    <div ref={layerRef} {...layerProps} className={`relative h-full w-full ${layerProps?.className ?? ""}`} />
    {children}
  </div>;
}
