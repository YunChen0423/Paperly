"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { PanelRightOpen } from "lucide-react";
import { useDetailBreadcrumb } from "@/components/layout/DetailBreadcrumb";

const CollapseInformationContext = createContext<(() => void) | null>(null);
export function useCollapsePaperInformation() { return useContext(CollapseInformationContext); }

export function PaperDetailLayout({ reader, information, title }: { reader: React.ReactNode; information: React.ReactNode; title: string }) {
  useDetailBreadcrumb(title);
  const [width, setWidth] = useState(420);
  const [collapsed, setCollapsed] = useState(false);
  const collapseInformation = useCallback(() => setCollapsed(true), []);
  const startResize = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  }, []);
  const resize = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    setWidth(Math.max(280, Math.min(720, window.innerWidth - event.clientX, window.innerWidth - 360)));
  }, []);

  return (
    <div className="flex h-full min-h-0 overflow-hidden flex-col md:flex-row">
      <section aria-label="PDF 预览" className="min-h-0 min-w-0 flex-1 overflow-hidden">{reader}</section>
      {!collapsed && <div
        role="separator"
        aria-label="拖拽调整论文信息栏宽度"
        aria-orientation="vertical"
        tabIndex={0}
        onPointerDown={startResize}
        onPointerMove={resize}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            setWidth((current) => Math.max(280, Math.min(720, current + (event.key === "ArrowLeft" ? 24 : -24))));
          }
        }}
        className="hidden w-1 shrink-0 cursor-col-resize bg-muted/30 transition-colors hover:bg-primary/30 focus-visible:bg-primary/30 md:block"
      />}
      {collapsed ? <button type="button" onClick={() => setCollapsed(false)} aria-label="展开论文信息栏" data-tooltip="展开论文信息栏" className="flex shrink-0 items-center justify-center border-t px-2 text-muted-foreground hover:bg-muted/40 md:border-l md:border-t-0"><PanelRightOpen className="h-4 w-4" /></button> :
        <aside aria-label="论文信息" className="h-1/2 min-h-0 w-full shrink-0 overflow-y-auto overscroll-none border-t bg-background px-5 py-4 md:h-full md:w-[var(--info-width)] md:border-t-0" style={{ "--info-width": `${width}px` } as React.CSSProperties}>
          <CollapseInformationContext.Provider value={collapseInformation}>{information}</CollapseInformationContext.Provider>
        </aside>}
    </div>
  );
}
