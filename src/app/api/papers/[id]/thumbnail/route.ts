import { NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { getPaper, updatePaper } from "@/features/papers/paper-service";
import { fetchPaperFile, uploadPaperFile } from "@/lib/storage/paper-files";
import { selectRepresentativeFigure } from "@/lib/pdf/figure-selection";
import { tryPdfWork } from "@/lib/pdf/work-limit";

export const runtime = "nodejs";
const run = promisify(execFile);
sharp.cache({ memory: 16, files: 0, items: 32 });
sharp.concurrency(1);

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const paper = await getPaper(id);
  if (!paper?.pdf_source) return new NextResponse(null, { status: 404 });
  const cached = paper.ai_values.__thumbnail_url;
  if (typeof cached === "string") return NextResponse.redirect(cached);
  if (paper.ai_values.__thumbnail_checked_v2 === "none") return new NextResponse(null, { status: 404 });

  const release = tryPdfWork("thumbnail");
  if (!release) return new NextResponse(null, { status: 429, headers: { "Retry-After": "3", "Cache-Control": "no-store" } });

  let directory: string | undefined;
  try {
    const response = await fetchPaperFile(paper.pdf_source, { signal: AbortSignal.timeout(20000) }, id);
    if (!response.ok || Number(response.headers.get("content-length") || 0) > 50_000_000) throw new Error("PDF 不可读取或过大");
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > 50_000_000) throw new Error("PDF 过大");
    const figure = await selectRepresentativeFigure(bytes);
    if (!figure) {
      await updatePaper(id, { ai_values: { ...paper.ai_values, __thumbnail_checked_v2: "none" } });
      return new NextResponse(null, { status: 404 });
    }

    directory = await mkdtemp(join(tmpdir(), "paperly-figure-"));
    const pdf = join(directory, "paper.pdf");
    const output = join(directory, "page");
    await writeFile(pdf, Buffer.from(bytes));
    await run("pdftoppm", ["-f", String(figure.page), "-l", String(figure.page), "-singlefile", "-scale-to", "1200", "-png", pdf, output], {
      timeout: 30000,
      maxBuffer: 1024 * 1024,
      env: {
        ...process.env,
        OMP_NUM_THREADS: "1",
        XDG_CACHE_HOME: tmpdir(),
        ...(process.platform === "darwin" ? { FONTCONFIG_FILE: join(process.cwd(), "src/lib/pdf/fontconfig.xml") } : {}),
      },
    });
    const page = sharp(await readFile(`${output}.png`));
    const metadata = await page.metadata();
    const width = metadata.width || 1200;
    const height = metadata.height || 1200;
    const margin = 0.012;
    const left = Math.max(0, Math.floor((figure.x - margin) * width));
    const top = Math.max(0, Math.floor((figure.y - margin) * height));
    const cropWidth = Math.min(width - left, Math.ceil((figure.width + margin * 2) * width));
    const cropHeight = Math.min(height - top, Math.ceil((figure.height + margin * 2) * height));
    const thumbnail = await page.extract({ left, top, width: cropWidth, height: cropHeight })
      .resize(960, 540, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 78 }).toBuffer();
    const url = await uploadPaperFile(id, "auto-cover", thumbnail, "image/webp");
    await updatePaper(id, { ai_values: { ...paper.ai_values, __thumbnail_url: url } });
    return new NextResponse(new Uint8Array(thumbnail), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.warn("无法生成论文代表图片", id, error);
    return new NextResponse(null, { status: 503 });
  } finally {
    try {
      if (directory) await rm(directory, { recursive: true, force: true });
    } finally { release(); }
  }
}
