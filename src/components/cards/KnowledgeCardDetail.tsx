"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { PDFViewerLoader } from "@/components/reader/PDFViewerLoader";
import { updateCardAction } from "@/features/knowledge-cards/card-actions";
import type { KnowledgeCard } from "@/types/knowledge-card";
import type { Paper } from "@/types/paper";
import type { Project } from "@/types/project";
import type { Highlight } from "@/types/highlight";
import { useDetailBreadcrumb } from "@/components/layout/DetailBreadcrumb";

export function KnowledgeCardDetail({
  card,
  sourcePaper,
  sourceHighlight,
  sourceHighlights,
  projects,
}: {
  card: KnowledgeCard;
  sourcePaper: Paper | null;
  sourceHighlight: Highlight | null;
  sourceHighlights: Highlight[];
  projects: Project[];
}) {
  useDetailBreadcrumb(card.title);
  const [title, setTitle] = useState(card.title);
  const [content, setContent] = useState(card.content);
  const [tags, setTags] = useState(card.tags.join(", "));
  const [projectIds, setProjectIds] = useState<string[]>(card.project_ids);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const savedRef = useRef({ title: card.title, content: card.content, tags: card.tags.join(", "), projectIds: card.project_ids });

  async function saveField(field: "title" | "content" | "tags" | "projectIds", value: string | string[]) {
    if (JSON.stringify(savedRef.current[field]) === JSON.stringify(value)) return;
    setSaving(true);
    setSaveError("");
    try {
      const patch = field === "projectIds" ? { project_ids: value as string[] } : field === "tags" ? { tags: String(value).split(/[,，]/).map(tag => tag.trim()).filter(Boolean) } : { [field]: value as string };
      await updateCardAction(card.id, patch);
      savedRef.current = { ...savedRef.current, [field]: value };
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "自动保存失败");
    } finally {
      setSaving(false);
    }
  }

  function toggleProject(projectId: string) {
    const next = projectIds.includes(projectId) ? projectIds.filter(id => id !== projectId) : [...projectIds, projectId];
    setProjectIds(next);
    void saveField("projectIds", next);
  }

  return (
    <div className="flex h-full min-h-0 flex-col lg:flex-row">
      {sourcePaper?.pdf_source && (
        <section className="flex min-h-[500px] min-w-0 flex-1 flex-col border-b lg:min-h-0 lg:border-b-0 lg:border-r" aria-label="来源 PDF 预览">
          <div className="min-h-0 flex-1">
            <PDFViewerLoader
              paper={sourcePaper}
              initialHighlights={sourceHighlights}
              initialPage={sourceHighlight?.page ?? card.source_page ?? 1}
              compact
              sourceFocus={{
                text: card.source_text ?? sourceHighlight?.text ?? null,
                position: sourceHighlight?.position ?? null,
              }}
            />
          </div>
        </section>
      )}
      <div className="min-h-0 w-full overflow-y-auto p-5 lg:w-[380px] lg:shrink-0 lg:p-6">
      <div className="space-y-6">
      {(card.source_text || sourceHighlight?.text) && <blockquote className="rounded-xl bg-muted/35 px-4 py-3 text-sm leading-relaxed select-text"><span aria-hidden="true" className="mr-1 font-serif text-xl leading-none text-primary/60">“</span>{card.source_text || sourceHighlight?.text}<span aria-hidden="true" className="ml-1 font-serif text-xl leading-none text-primary/60">”</span></blockquote>}
      <div className="space-y-3">
        <div className="grid gap-1.5">
          <Label>Title</Label>
          <Input value={title} onChange={(event) => setTitle(event.target.value)} onBlur={() => void saveField("title", title)} />
        </div>
        <div className="grid gap-1.5">
          <Label>Content</Label>
          <Textarea
            value={content}
            onChange={(event) => setContent(event.target.value)}
            onBlur={() => void saveField("content", content)}
            rows={8}
          />
        </div>

        <div className="grid gap-1.5">
          <Label>Projects</Label>
          <div className="flex flex-wrap gap-1.5">
            {projects.map((project) => (
              <button
                key={project.id}
                type="button"
                onClick={() => toggleProject(project.id)}
                className={cn(
                  "rounded-md border px-2.5 py-0.5 text-xs font-semibold transition-colors",
                  projectIds.includes(project.id)
                    ? "border-transparent bg-primary text-primary-foreground"
                    : "bg-background text-foreground hover:bg-accent",
                )}
              >
                {project.name}
              </button>
            ))}
            {projects.length === 0 && (
              <Badge variant="outline">暂无 Project</Badge>
            )}
          </div>
        </div>

        <div className="grid gap-1.5">
          <Label>Tags</Label>
          <Input
            value={tags}
            onChange={(event) => setTags(event.target.value)}
            onBlur={() => void saveField("tags", tags)}
            placeholder="逗号分隔"
          />
        </div>

        {saving && <p role="status" className="text-xs text-muted-foreground">保存中…</p>}
        {saveError && <p role="alert" className="text-xs text-destructive">{saveError}</p>}
      </div>

      <Separator />

      <div className="space-y-2 text-sm">
        <h3 className="font-semibold">来源</h3>
        {sourcePaper ? (
          <>
            <div>
              <span className="text-muted-foreground">Source Paper：</span>
              <Link
                href={`/papers/${sourcePaper.id}`}
                className="text-primary hover:underline"
              >
                {sourcePaper.title}
              </Link>
            </div>
            {sourcePaper.publication_source && <div><span className="text-muted-foreground">来源：</span>{sourcePaper.publication_source}</div>}
            {sourcePaper.published_at && <div><span className="text-muted-foreground">发布时间：</span>{sourcePaper.published_at}</div>}
            {card.source_page != null && (
              <div>
                <span className="text-muted-foreground">Source Page：</span>
                {card.source_page}
              </div>
            )}
          </>
        ) : (
          <p className="text-muted-foreground">无来源论文</p>
        )}
        {projects.some((project) => projectIds.includes(project.id) || sourcePaper?.project_ids.includes(project.id)) && <div><span className="text-muted-foreground">Project：</span>{projects.filter((project) => projectIds.includes(project.id) || sourcePaper?.project_ids.includes(project.id)).map((project) => project.name).join("、")}</div>}
      </div>
      </div>
      </div>
    </div>
  );
}
