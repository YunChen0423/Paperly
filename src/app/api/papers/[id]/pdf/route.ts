import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import {
  attachPdfBufferToPaper,
  MAX_ATTACHED_PDF_BYTES,
  validPaperId,
} from "@/features/papers/attach-pdf";

export const runtime = "nodejs";

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!validPaperId(id)) return jsonError("论文 ID 无效", 400);

  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/pdf" && contentType !== "application/octet-stream") {
    return jsonError("仅支持 PDF 文件", 415);
  }

  const declaredSize = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredSize) && declaredSize > MAX_ATTACHED_PDF_BYTES) {
    return jsonError("单个 PDF 不能超过 50 MB", 413);
  }

  let buffer: ArrayBuffer;
  try {
    buffer = await request.arrayBuffer();
  } catch {
    return jsonError("上传连接提前中断，请检查网络后重试", 400);
  }

  try {
    const result = await attachPdfBufferToPaper(id, buffer);
    revalidatePath("/library");
    revalidatePath(`/papers/${id}`);
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "PDF 上传失败";
    const status = /不存在|无权访问/.test(message) ? 404
      : /不能超过/.test(message) ? 413
      : /无法解析|为空|仅支持|ID 无效/.test(message) ? 400
      : 500;
    return jsonError(message, status);
  }
}
