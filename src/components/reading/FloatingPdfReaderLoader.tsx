"use client";

import dynamic from "next/dynamic";
import { LoaderCircle } from "lucide-react";
import type { FloatingPdfReaderProps } from "./FloatingPdfReader";

const FloatingPdfReader = dynamic(
  () => import("./FloatingPdfReader").then((mod) => mod.FloatingPdfReader),
  {
    ssr: false,
    loading: () => <main className="flex h-screen flex-col items-center justify-center gap-3 rounded-[20px] bg-background text-foreground">
      <LoaderCircle className="h-6 w-6 animate-spin text-primary" />
      <p className="text-sm text-muted-foreground">正在加载 PDF…</p>
    </main>,
  },
);

export function FloatingPdfReaderLoader(props: FloatingPdfReaderProps) {
  return <FloatingPdfReader {...props} />;
}
