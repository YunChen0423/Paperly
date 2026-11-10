"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type TooltipTarget = { element: HTMLElement; text: string };

/** Shared, fast tooltips for all data-tooltip controls, including portal UIs. */
export function TooltipSystem() {
  const id = useId();
  const [target, setTarget] = useState<TooltipTarget | null>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const tooltipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending: HTMLElement | null = null;
    const hide = () => {
      clearTimeout(timer);
      pending = null;
      setTarget(null);
    };
    const find = (node: EventTarget | null) => node instanceof Element
      ? node.closest<HTMLElement>("[data-tooltip]") : null;
    const show = (element: HTMLElement | null) => {
      if (pending === element) return;
      hide();
      const text = element?.dataset.tooltip;
      if (!element || !text) return;
      pending = element;
      timer = setTimeout(() => {
        if (element.isConnected) setTarget({ element, text });
      }, 100);
    };
    const over = (event: PointerEvent) => {
      if (event.pointerType !== "touch") show(find(event.target));
    };
    const out = (event: PointerEvent) => {
      if (find(event.relatedTarget) !== pending) hide();
    };
    const focus = (event: FocusEvent) => show(find(event.target));
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") hide(); };
    document.addEventListener("pointerover", over, true);
    document.addEventListener("pointerout", out, true);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("focusin", focus, true);
    document.addEventListener("focusout", hide, true);
    document.addEventListener("keydown", key, true);
    document.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    window.addEventListener("resize", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", over, true);
      document.removeEventListener("pointerout", out, true);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("focusin", focus, true);
      document.removeEventListener("focusout", hide, true);
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
      window.removeEventListener("resize", hide);
    };
  }, []);

  useLayoutEffect(() => {
    if (!target || !tooltipRef.current) return;
    const anchor = target.element.getBoundingClientRect();
    const tooltip = tooltipRef.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - tooltip.width - 8, anchor.left + (anchor.width - tooltip.width) / 2));
    const below = anchor.bottom + 8;
    const top = below + tooltip.height <= window.innerHeight - 8
      ? below : Math.max(8, anchor.top - tooltip.height - 8);
    setPosition({ left, top });
    const previous = target.element.getAttribute("aria-describedby");
    target.element.setAttribute("aria-describedby", [previous, id].filter(Boolean).join(" "));
    return () => {
      if (previous) target.element.setAttribute("aria-describedby", previous);
      else target.element.removeAttribute("aria-describedby");
    };
  }, [id, target]);

  if (!target) return null;
  return createPortal(<div
    ref={tooltipRef}
    id={id}
    role="tooltip"
    className="pointer-events-none fixed z-[10000] max-w-[min(280px,calc(100vw-16px))] whitespace-pre-line break-words rounded-lg border border-slate-200/80 bg-white/95 px-3 py-2 text-xs leading-relaxed text-slate-700 shadow-sm"
    style={position}
  >{target.text}</div>, document.body);
}
