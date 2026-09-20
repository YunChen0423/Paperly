"use server";

import sharp from "sharp";
import { revalidatePath } from "next/cache";
import { getPaper, updatePaper } from "./paper-service";
import { uploadPaperFile } from "@/lib/storage/paper-files";

async function saveCover(paperId: string, image: Buffer): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(paperId)) throw new Error("论文 ID 无效");
  const paper = await getPaper(paperId);
  if (!paper?.pdf_source) throw new Error("找不到论文 PDF");
  const thumbnail = await sharp(image, { limitInputPixels: 16_000_000 })
    .resize(960, 540, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 78 })
    .toBuffer();
  // 手动封面单独存储，不覆盖首次自动提取的代表插图。
  const url = await uploadPaperFile(paperId, "cover", thumbnail, "image/webp");
  const latestPaper = await getPaper(paperId);
  if (!latestPaper) throw new Error("论文已不存在");
  await updatePaper(paperId, { ai_values: { ...latestPaper.ai_values, __thumbnail_url: url, __thumbnail_manual: "true" } });
  revalidatePath("/library");
  revalidatePath(`/papers/${paperId}`);
}

export async function setPaperCoverAction(paperId: string, dataUrl: string): Promise<void> {
  if (!dataUrl.startsWith("data:image/webp;base64,") || dataUrl.length > 2_800_000) throw new Error("封面图片格式无效或过大");
  await saveCover(paperId, Buffer.from(dataUrl.slice("data:image/webp;base64,".length), "base64"));
}

export async function uploadPaperCoverAction(paperId: string, formData: FormData): Promise<void> {
  const file = formData.get("file");
  if (!(file instanceof File) || !file.type.startsWith("image/") || file.size > 10_000_000) throw new Error("请选择 10MB 以内的图片");
  await saveCover(paperId, Buffer.from(await file.arrayBuffer()));
}

export async function resetPaperCoverAction(paperId: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(paperId)) throw new Error("论文 ID 无效");
  const paper = await getPaper(paperId);
  if (!paper) throw new Error("论文不存在");
  const aiValues = { ...paper.ai_values };
  delete aiValues.__thumbnail_url;
  delete aiValues.__thumbnail_manual;
  delete aiValues.__thumbnail_checked_v2;
  await updatePaper(paperId, { ai_values: aiValues });
  revalidatePath("/library");
  revalidatePath(`/papers/${paperId}`);
}
