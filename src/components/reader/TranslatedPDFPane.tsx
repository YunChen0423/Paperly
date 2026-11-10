"use client";

import { useEffect, useState, type DragEvent, type HTMLAttributes, type ReactNode, type RefObject } from "react";
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from "pdfjs-dist";
import { ContinuousPDFPage } from "./ContinuousPDFPage";
import { READING_MARKER_MIME } from "@/lib/reading-marker";

GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

export function TranslatedPDFPane({ url, displayScale, renderScale, scrollRef, onScroll, onMarkerDrop, onReady, onPageRendered, onDocument, layerPropsForPage, childrenForPage, hidden = false }: {
  url: string;
  displayScale: number;
  renderScale: number;
  scrollRef: RefObject<HTMLDivElement | null>;
  onScroll: () => void;
  onMarkerDrop?: (event: DragEvent<HTMLDivElement>) => void;
  onReady: () => void;
  onPageRendered?: (layer: HTMLDivElement, textLayer: HTMLDivElement, pageNumber: number) => void;
  onDocument?: (document: PDFDocumentProxy | null) => void;
  layerPropsForPage?: (pageNumber: number) => HTMLAttributes<HTMLDivElement>;
  childrenForPage?: (pageNumber: number) => ReactNode;
  hidden?: boolean;
}) {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [pageSize, setPageSize] = useState({ width: 918, height: 1188 });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setDocument(null);
    onDocument?.(null);
    const task = getDocument({ url });
    task.promise.then(async (loaded) => {
      if (cancelled) { await loaded.destroy(); return; }
      const firstPage = await loaded.getPage(1);
      const viewport = firstPage.getViewport({ scale: 1 });
      if (cancelled) return;
      setPageSize({ width: viewport.width, height: viewport.height });
      setDocument(loaded);
      onDocument?.(loaded);
      setError(null);
    }).catch(() => { if (!cancelled) setError("译文 PDF 加载失败"); });
    return () => {
      cancelled = true;
      onDocument?.(null);
      // Let child page effects cancel their render tasks before the shared
      // PDF.js transport is destroyed. Destroying it synchronously can leave
      // an in-flight getPage call reading a null `sendWithPromise` transport.
      window.setTimeout(() => { void task.destroy(); }, 0);
    };
  }, [url, onDocument]);

  useEffect(() => {
    if (document) requestAnimationFrame(onReady);
  }, [document, onReady]);

  return <aside aria-label="中文 PDF 对照" aria-hidden={hidden || undefined} className={`relative min-w-0 flex-1 flex-col ${hidden ? "hidden" : "flex"}`}>
    <div ref={scrollRef} onScroll={onScroll} onDragOver={(event) => { if (onMarkerDrop && event.dataTransfer.types.includes(READING_MARKER_MIME)) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; } }} onDrop={onMarkerDrop} className="min-h-0 flex-1 overflow-auto overscroll-none bg-muted/20 p-6">
      {error ? <p role="alert" className="text-center text-sm text-destructive">{error}</p> : !document ? <p className="text-center text-sm text-muted-foreground">加载译文 PDF…</p> :
        <div className="flex flex-col gap-6">
          {Array.from({ length: document.numPages }, (_, index) => <ContinuousPDFPage
            key={index + 1}
            document={document}
            pageNumber={index + 1}
            displayScale={displayScale}
            renderScale={renderScale}
            scrollRoot={scrollRef}
            baseSize={pageSize}
            onRendered={onPageRendered}
            layerProps={layerPropsForPage?.(index + 1)}
          >{childrenForPage?.(index + 1)}</ContinuousPDFPage>)}
        </div>}
    </div>
  </aside>;
}
