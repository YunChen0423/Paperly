import { NextResponse } from "next/server";
import { getPaper } from "@/features/papers/paper-service";
import { paperFileUrl, signedPaperFileUrl, type PaperFileKind } from "@/lib/storage/paper-files";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; kind: string }> }) {
  const { id, kind } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !["original", "translation", "cover", "auto-cover"].includes(kind)) {
    return new NextResponse(null, { status: 404 });
  }
  const paper = await getPaper(id);
  if (!paper) return new NextResponse(null, { status: 404 });
  const url = paperFileUrl(id, kind as PaperFileKind);
  const referenced = kind === "original" ? paper.pdf_source === url :
    kind === "translation" ? paper.ai_values.__translated_pdf_url === url :
    paper.ai_values.__thumbnail_url === url;
  if (!referenced) return new NextResponse(null, { status: 404 });
  try {
    return NextResponse.redirect(await signedPaperFileUrl(id, kind as PaperFileKind), {
      status: 307,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return new NextResponse("文件存储暂不可用", { status: 503 });
  }
}
