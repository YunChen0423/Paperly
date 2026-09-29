import { NextResponse } from "next/server";
import { getPaper } from "@/features/papers/paper-service";
import { paperFileUrl, signedPaperFileUrl, type PaperFileKind } from "@/lib/storage/paper-files";
import { readTranslationVariants } from "@/features/papers/translation-cache";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ id: string; kind: string }> }) {
  const { id, kind } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !["original", "translation", "translation-local", "translation-hunyuan", "cover", "auto-cover"].includes(kind)) {
    return new NextResponse(null, { status: 404 });
  }
  const paper = await getPaper(id);
  if (!paper) return new NextResponse(null, { status: 404 });
  const url = paperFileUrl(id, kind as PaperFileKind);
  const variants = readTranslationVariants(paper.ai_values);
  const referenced = kind === "original" ? paper.pdf_source === url :
    kind === "translation" ? paper.ai_values.__translated_pdf_url === url || Object.values(variants).some((variant) => variant?.url === url) :
    kind === "translation-local" ? variants.local?.url === url :
    kind === "translation-hunyuan" ? variants.hunyuan?.url === url :
    paper.ai_values.__thumbnail_url === url;
  if (!referenced) return new NextResponse(null, { status: 404 });
  try {
    // PDF.js must read same-origin bytes; redirecting to private R2 requires bucket CORS.
    const range = request.headers.get("range");
    const upstream = await fetch(await signedPaperFileUrl(id, kind as PaperFileKind), {
      headers: range ? { Range: range } : undefined,
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(30_000)]),
    });
    if ((!upstream.ok && upstream.status !== 416) || (!upstream.body && upstream.status !== 416)) {
      return new NextResponse("文件读取失败", { status: upstream.status === 404 ? 404 : 502 });
    }

    const headers = new Headers({ "Cache-Control": "private, no-store" });
    for (const name of ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified"]) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new NextResponse(upstream.body, { status: upstream.status, headers });
  } catch {
    return new NextResponse("文件存储暂不可用", { status: 503 });
  }
}
