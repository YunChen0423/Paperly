"use client";

import { useEffect, useRef, useState } from "react";
import type { Paper } from "@/types/paper";

type ThumbnailState = "loading" | "ready" | "empty" | "error";

export function PaperThumbnail({ paper }: { paper: Paper }) {
  const container = useRef<HTMLDivElement>(null);
  const cached = paper.ai_values.__thumbnail_url;
  const [visible, setVisible] = useState(false);
  const [state, setState] = useState<ThumbnailState>("loading");
  const [src, setSrc] = useState(typeof cached === "string" ? cached : "");

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "250px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || typeof cached === "string") return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    const sleep = (ms: number) => new Promise<void>((resolve) => {
      const finish = () => { window.clearTimeout(timer); controller.signal.removeEventListener("abort", finish); resolve(); };
      const timer = window.setTimeout(finish, ms);
      controller.signal.addEventListener("abort", finish, { once: true });
    });
    const fetchThumbnail = async () => {
      for (let attempt = 0; ; attempt++) {
        controller.signal.throwIfAborted();
        const response = await fetch(`/api/papers/${paper.id}/thumbnail`, { signal: controller.signal });
        if (response.status !== 429 || attempt >= 15) return response;
        const retry = Number(response.headers.get("Retry-After")) || 3;
        await sleep(Math.min(10000, Math.max(1000, retry * 1000)) + Math.random() * 1000);
      }
    };
    fetchThumbnail()
      .then(async (response) => {
        if (response.status === 404) { setState("empty"); return; }
        if (!response.ok) throw new Error("thumbnail unavailable");
        objectUrl = URL.createObjectURL(await response.blob());
        if (!controller.signal.aborted) setSrc(objectUrl);
      })
      .catch(() => { if (!controller.signal.aborted) setState("error"); });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [visible, cached, paper.id]);

  return (
    <div ref={container} className="relative mb-4 flex h-40 items-center justify-center overflow-hidden rounded-md bg-muted/40">
      {state !== "ready" && <span role="status" className="px-3 text-center text-xs text-muted-foreground">
        {state === "loading" ? "论文插图加载中…" : state === "empty" ? "未识别到可提取的论文插图" : "插图暂时无法加载"}
      </span>}
      {visible && src && <img
        src={src}
        alt={`${paper.chinese_title || paper.title}的论文插图`}
        className={`absolute inset-0 h-full w-full bg-muted/40 object-contain ${state === "ready" ? "" : "opacity-0"}`}
        onLoad={() => setState("ready")}
        onError={() => setState("error")}
      />}
    </div>
  );
}
