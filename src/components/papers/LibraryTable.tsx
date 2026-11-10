"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Download, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { deletePapersAction } from "@/features/papers/paper-actions";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PaperFilters, type PaperFilterState } from "./PaperFilters";
import { PaperThumbnail } from "./PaperThumbnail";
import type { Paper } from "@/types/paper";
import type { Project } from "@/types/project";

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function exportCsv(papers: Paper[]): string {
  const rows = [
    ["原文标题", "中文简要标题", "官网链接", "PDF 链接", "来源", "类型", "发布时间", "关键词", "阅读状态"],
    ...papers.map((paper) => [
      paper.title,
      paper.chinese_title ?? "",
      paper.website_url ?? "",
      paper.pdf_source ?? "",
      paper.publication_source ?? "",
      paper.paper_types.join("; "),
      paper.published_at ?? "",
      paper.keywords.join("; "),
      paper.reading_status,
    ]),
  ];
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
}

function pdfFileName(paper: Paper): string {
  const title = (paper.title || "paper").replace(/[\\/:*?"<>|]/g, "_").slice(0, 90);
  return `${title}-${paper.id.slice(0, 8)}.pdf`;
}

export function LibraryTable({
  papers,
  projects,
  view,
}: {
  papers: Paper[];
  projects: Project[];
  view: "table" | "cards";
}) {
  const router = useRouter();
  const [filters, setFilters] = useState<PaperFilterState>({
    search: "",
    status: "all",
    paperType: "all",
    projectId: "all",
    year: "all",
    publicationSource: "all",
  });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState<"download" | "delete" | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const projectName = useMemo(() => {
    const map = new Map<string, string>();
    for (const project of projects) map.set(project.id, project.name);
    return map;
  }, [projects]);

  const filtered = useMemo(() => {
    const query = filters.search.trim().toLowerCase();
    return papers.filter((paper) => {
      if (query) {
        const haystack = [
          paper.title,
          paper.chinese_title ?? "",
          ...paper.keywords,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      if (filters.status !== "all" && paper.reading_status !== filters.status)
        return false;
      if (filters.paperType !== "all" && !paper.paper_types.includes(filters.paperType))
        return false;
      if (filters.year !== "all" && (paper.published_at?.match(/^\d{4}/)?.[0] ?? "unknown") !== filters.year) return false;
      if (filters.publicationSource !== "all" && (paper.publication_source?.trim() || "unknown") !== filters.publicationSource) return false;
      if (
        filters.projectId !== "all" &&
        !paper.project_ids.includes(filters.projectId)
      )
        return false;
      return true;
    });
  }, [papers, filters]);

  const selectedPapers = papers.filter((paper) => selectedIds.has(paper.id));
  const allFilteredSelected =
    filtered.length > 0 && filtered.every((paper) => selectedIds.has(paper.id));

  function toggleSelected(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setMessage(null);
  }

  function toggleAllFiltered() {
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const paper of filtered) {
        if (allFilteredSelected) next.delete(paper.id);
        else next.add(paper.id);
      }
      return next;
    });
    setMessage(null);
  }

  async function downloadSelected() {
    if (selectedPapers.length === 0) return;
    if (selectedPapers.length > 20) {
      setMessage("为避免浏览器内存过高，每次最多打包 20 篇论文。请分批选择。");
      return;
    }
    setBusy("download");
    setMessage(null);
    try {
      const { strToU8, zipSync } = await import("fflate");
      const entries: Record<string, Uint8Array> = {
        "paperly-metadata.csv": strToU8(exportCsv(selectedPapers)),
      };
      let totalBytes = 0;
      let included = 0;
      let skipped = 0;
      for (const paper of selectedPapers) {
        if (!paper.pdf_source) {
          skipped++;
          continue;
        }
        try {
          const response = await fetch(paper.pdf_source);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const content = new Uint8Array(await response.arrayBuffer());
          totalBytes += content.byteLength;
          if (totalBytes > 100 * 1024 * 1024) {
            throw new Error("总 PDF 大小超过 100 MB，请分批下载");
          }
          entries[pdfFileName(paper)] = content;
          included++;
        } catch (error) {
          if (error instanceof Error && error.message.includes("超过 100 MB")) {
            throw error;
          }
          skipped++;
        }
      }
      const archive = zipSync(entries, { level: 0 });
      const blob = new Blob([new Uint8Array(archive)], { type: "application/zip" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `paperly-${new Date().toISOString().slice(0, 10)}.zip`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setMessage(
        `已打包 ${included} 个 PDF 和元数据 CSV。${skipped ? `${skipped} 个 PDF 无法获取，其链接仍保留在 CSV 中。` : ""}`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "下载失败，请稍后重试");
    } finally {
      setBusy(null);
    }
  }

  async function deleteSelected() {
    if (selectedPapers.length === 0) return;
    const confirmed = window.confirm(
      `确定删除选中的 ${selectedPapers.length} 篇论文吗？相关高亮会删除，知识卡片会保留但失去来源链接。已上传的 PDF 文件暂留在 Storage。此操作不能在应用内撤销。`,
    );
    if (!confirmed) return;
    setBusy("delete");
    setMessage(null);
    try {
      const count = await deletePapersAction(selectedPapers.map((paper) => paper.id));
      setSelectedIds(new Set());
      setMessage(`已删除 ${count} 篇论文记录。`);
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "删除失败，请稍后重试");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="sticky top-[77px] z-20 overflow-x-auto border-b bg-background/95 py-3 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-background/85">
        <PaperFilters value={filters} onChange={setFilters} projects={projects} papers={papers} />
      </div>

      {selectedPapers.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 p-2">
          <span className="mr-1 text-sm">已选 {selectedPapers.length} 篇</span>
          <Button size="sm" variant="outline" onClick={downloadSelected} disabled={busy !== null}>
            <Download />
            {busy === "download" ? "打包中…" : "下载 PDF + CSV"}
          </Button>
          <Button size="sm" variant="destructive" onClick={deleteSelected} disabled={busy !== null}>
            <Trash2 />
            {busy === "delete" ? "删除中…" : "删除所选"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())} disabled={busy !== null}>
            清空选择
          </Button>
        </div>
      )}
      {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}

      {view === "cards" ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((paper) => (
            <article
              key={paper.id}
              onClick={(event) => {
                if ((event.target as Element).closest("input, button, a") || window.getSelection()?.toString()) return;
                router.push(`/papers/${paper.id}`);
              }}
              onMouseEnter={() => router.prefetch(`/papers/${paper.id}`)}
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault();
                  router.push(`/papers/${paper.id}`);
                }
              }}
              aria-label={`查看论文：${paper.title}`}
              className="relative flex min-h-56 cursor-pointer flex-col rounded-lg border bg-card p-4 shadow-sm transition-shadow hover:shadow-md"
            >
              {paper.pdf_source && <PaperThumbnail paper={paper} />}
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={selectedIds.has(paper.id)}
                  onChange={() => toggleSelected(paper.id)}
                  aria-label={`选择论文：${paper.title || "未命名论文"}`}
                  className="mt-1 h-4 w-4 shrink-0 accent-primary"
                />
                <div className="min-w-0 flex-1">
                  <p className="select-text font-semibold leading-snug text-foreground">{paper.chinese_title || paper.title}</p>
                  {paper.chinese_title && <p className="mt-1 select-text text-xs leading-snug text-muted-foreground">{paper.title}</p>}
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {paper.paper_types.map((type) => <Badge key={type} variant="secondary">{type}</Badge>)}
                {paper.keywords.slice(0, 2).map((keyword) => <Badge key={keyword} variant="outline" className="max-w-full truncate">{keyword}</Badge>)}
              </div>
              <div className="mt-auto space-y-1 pt-4 text-xs text-muted-foreground">
                <p className="truncate">{paper.publication_source ?? "来源待补充"}{paper.published_at ? ` · ${paper.published_at}` : ""}</p>
                <p>添加于 {new Date(paper.created_at).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" })} · {paper.reading_status}</p>
              </div>
            </article>
          ))}
          {filtered.length === 0 && <p className="col-span-full rounded-lg border p-8 text-center text-muted-foreground">暂无论文</p>}
        </div>
      ) : <div className="rounded-lg border">
        <Table className="min-w-[1850px] table-fixed whitespace-nowrap">
          <TableHeader>
            <TableRow>
              <TableHead className="w-12 text-center">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={toggleAllFiltered}
                  aria-label="全选当前筛选结果"
                  className="h-4 w-4 accent-primary"
                />
              </TableHead>
              <TableHead className="w-[370px]">原文标题</TableHead>
              <TableHead className="w-[250px]">中文简要标题</TableHead>
              <TableHead className="w-[160px]">来源</TableHead>
              <TableHead className="w-[210px]">类型</TableHead>
              <TableHead className="w-[130px]">发布时间</TableHead>
              <TableHead className="w-[340px]">关键词</TableHead>
              <TableHead className="w-[110px]">阅读状态</TableHead>
              <TableHead className="w-[160px]">Project</TableHead>
              <TableHead className="w-10">
                <span className="sr-only">查看详情</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={10} className="h-24 text-center text-muted-foreground">
                  暂无论文
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((paper) => (
                <TableRow
                  key={paper.id}
                  className="cursor-pointer transition-colors hover:bg-muted/50"
                  onClick={(event) => {
                    if ((event.target as Element).closest("input, button, a") || window.getSelection()?.toString()) return;
                    router.push(`/papers/${paper.id}`);
                  }}
                  onMouseEnter={() => router.prefetch(`/papers/${paper.id}`)}
                >
                  <TableCell className="text-center">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(paper.id)}
                      onChange={() => toggleSelected(paper.id)}
                      onClick={(event) => event.stopPropagation()}
                      aria-label={`选择论文：${paper.title || "未命名论文"}`}
                      className="h-4 w-4 accent-primary"
                    />
                  </TableCell>
                  <TableCell className="font-medium">
                    <span className="block select-text whitespace-normal break-words text-foreground" data-tooltip={paper.title}>
                      {paper.title || "(未命名论文)"}
                    </span>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    <span className="block select-text whitespace-normal break-words" data-tooltip={paper.chinese_title ?? undefined}>{paper.chinese_title ?? "—"}</span>
                  </TableCell>
                  <TableCell className="truncate" data-tooltip={paper.publication_source ?? undefined}>{paper.publication_source ?? "—"}</TableCell>
                  <TableCell>
                    <div className="flex flex-nowrap gap-1 overflow-hidden">
                      {paper.paper_types.map((type) => (
                        <Badge key={type} variant="secondary">
                          {type}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell>{paper.published_at ?? "—"}</TableCell>
                  <TableCell>
                    <div className="flex flex-nowrap gap-1 overflow-hidden">
                      {paper.keywords.slice(0, 3).map((keyword) => (
                        <Badge key={keyword} variant="outline" className="max-w-[150px] truncate" data-tooltip={keyword}>
                          {keyword}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell>{paper.reading_status}</TableCell>
                  <TableCell>
                    <div className="flex flex-nowrap gap-1 overflow-hidden">
                      {paper.project_ids.map((id) => (
                        <Badge key={id} variant="secondary">
                          {projectName.get(id) ?? id}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="text-right text-muted-foreground">
                    <Link href={`/papers/${paper.id}`} aria-label={`查看${paper.title}详情`} data-tooltip={`查看${paper.title}详情`}>
                      <ChevronRight className="ml-auto h-4 w-4" />
                    </Link>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      }
    </div>
  );
}
