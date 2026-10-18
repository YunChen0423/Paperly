"use server";

import { revalidatePath } from "next/cache";
import { fetchPaperFile } from "@/lib/storage/paper-files";
import { buildPaperSearchIndexFromBuffer } from "@/lib/papers/paper-search-index";
import { getPaper, listPapers } from "@/features/papers/paper-service";
import { invalidatePaperIndex } from "./search-service";

async function rebuildOne(paperId: string): Promise<boolean> {
  const paper = await getPaper(paperId);
  if (!paper?.pdf_source) return false;
  const response = await fetchPaperFile(paper.pdf_source, { signal: AbortSignal.timeout(60_000) }, paper.id);
  if (!response.ok) throw new Error(`PDF 读取失败 (${response.status})`);
  await buildPaperSearchIndexFromBuffer(paper.id, paper.title, await response.arrayBuffer());
  invalidatePaperIndex(paper.id);
  return true;
}

export async function rebuildPaperIndexAction(paperId: string): Promise<{ indexed: number; failed: number }> {
  if (!/^[0-9a-f-]{36}$/i.test(paperId)) throw new Error("论文 ID 无效");
  const indexed = await rebuildOne(paperId);
  revalidatePath("/search");
  revalidatePath("/network");
  return { indexed: indexed ? 1 : 0, failed: indexed ? 0 : 1 };
}

export async function rebuildMissingPaperIndexesAction(paperIds?: string[]): Promise<{ indexed: number; failed: number }> {
  const papers = await listPapers();
  const requested = paperIds ? new Set(paperIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id))) : null;
  const targets = papers.filter((paper) => paper.pdf_source && (!requested || requested.has(paper.id)));
  let indexed = 0;
  let failed = 0;
  // 限制为两路并发，避免同时解析大量 PDF 时占满 Node 内存。
  for (let offset = 0; offset < targets.length; offset += 2) {
    const results = await Promise.allSettled(targets.slice(offset, offset + 2).map((paper) => rebuildOne(paper.id)));
    for (const result of results) {
      if (result.status === "fulfilled" && result.value) indexed += 1;
      else failed += 1;
    }
  }
  revalidatePath("/search");
  revalidatePath("/network");
  return { indexed, failed };
}
