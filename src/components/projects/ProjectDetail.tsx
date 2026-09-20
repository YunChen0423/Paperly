"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import {
  deleteProjectAction,
  updateProjectAction,
} from "@/features/projects/project-actions";
import { ProjectPaperList } from "./ProjectPaperList";
import { ProjectCardList } from "./ProjectCardList";
import type { Project } from "@/types/project";
import type { Paper } from "@/types/paper";
import type { KnowledgeCard } from "@/types/knowledge-card";

export function ProjectDetail({
  project,
  papers,
  cards,
  allPapers,
  highlightTexts,
}: {
  project: Project;
  papers: Paper[];
  cards: KnowledgeCard[];
  allPapers: Paper[];
  highlightTexts: Record<string, string>;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? "");
  const [saving, setSaving] = useState(false);
  const readingCount = papers.filter(paper => paper.reading_status === "Reading").length;
  const readCount = papers.filter(paper => paper.reading_status === "Read").length;

  async function save() {
    setSaving(true);
    try {
      await updateProjectAction(project.id, {
        name,
        description: description || null,
      });
      setEditing(false);
    } catch (error) {
      console.error("保存 Project 失败", error);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    const confirmed = window.confirm(
      "确定删除这个 Project？论文与知识卡片本身不会被删除，仅解除关联。",
    );
    if (!confirmed) return;
    try {
      await deleteProjectAction(project.id);
      router.push("/projects");
    } catch (error) {
      console.error("删除 Project 失败", error);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        {editing ? (
          <div className="flex-1 space-y-2">
            <Input value={name} onChange={(event) => setName(event.target.value)} />
            <Textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={3}
            />
            <div className="flex gap-2">
              <Button size="sm" onClick={save} disabled={saving}>
                {saving ? "保存中…" : "保存"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                取消
              </Button>
            </div>
          </div>
        ) : (
          <div>
            <h1 className="text-2xl font-bold">{project.name}</h1>
          </div>
        )}

        {!editing && (
          <div className="flex shrink-0 gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setName(project.name);
                setDescription(project.description ?? "");
                setEditing(true);
              }}
            >
              <Pencil />
              编辑
            </Button>
            <Button variant="ghost" size="sm" onClick={remove}>
              <Trash2 />
              删除
            </Button>
          </div>
        )}
      </div>

      <section aria-label="项目概况" className="rounded-xl border bg-muted/20 p-5">
        <h2 className="text-sm font-semibold">项目概况</h2>
        <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">{project.description || "还没有项目描述，可以点击右上角编辑补充目标与研究方向。"}</p>
        <div className="mt-4 grid grid-cols-3 gap-3 border-t pt-4 text-center">
          <div><p className="text-xl font-semibold tabular-nums">{papers.length}</p><p className="text-xs text-muted-foreground">篇论文</p></div>
          <div><p className="text-xl font-semibold tabular-nums">{cards.length}</p><p className="text-xs text-muted-foreground">张知识卡片</p></div>
          <div><p className="text-xl font-semibold tabular-nums">{readCount + readingCount}</p><p className="text-xs text-muted-foreground">阅读中 / 已读</p></div>
        </div>
      </section>

      <Separator />

      <div className="space-y-2">
        <h2 className="font-semibold">Papers</h2>
        <ProjectPaperList papers={papers} />
      </div>

      <div className="space-y-2">
        <h2 className="font-semibold">Knowledge Cards</h2>
        <ProjectCardList cards={cards} papers={allPapers} projectName={project.name} highlightTexts={highlightTexts} />
      </div>
    </div>
  );
}
