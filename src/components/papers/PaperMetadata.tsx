"use client";

import { useEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { DEFAULT_PAPER_TYPES } from "@/config/default-paper-types";
import {
  loadPaperFieldsDisplay,
  type PaperFieldDisplay,
} from "@/lib/paper-fields-config";
import { updatePaperAction } from "@/features/papers/paper-actions";
import type { Paper, PaperInput } from "@/types/paper";
import type { Project } from "@/types/project";

type FormState = {
  title: string;
  chinese_title: string;
  website_url: string;
  publication_source: string;
  published_at: string;
  keywords: string;
  paper_types: string[];
  project_ids: string[];
};

function initialForm(paper: Paper): FormState {
  return {
    title: paper.title,
    chinese_title: paper.chinese_title ?? "",
    website_url: paper.website_url ?? "",
    publication_source: paper.publication_source ?? "",
    published_at: paper.published_at ?? "",
    keywords: paper.keywords.join(", "),
    paper_types: paper.paper_types,
    project_ids: paper.project_ids,
  };
}

export function PaperMetadata({
  paper,
  projects,
}: {
  paper: Paper;
  projects: Project[];
}) {
  const [displayFields, setDisplayFields] = useState<PaperFieldDisplay[]>([]);
  const [form, setForm] = useState<FormState>(() => initialForm(paper));
  const formRef = useRef(form);
  const savedFormRef = useRef(form);
  const pendingFieldsRef = useRef(new Set<keyof FormState>());
  const [savingField, setSavingField] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [editingField, setEditingField] = useState<string | null>(null);

  useEffect(() => {
    setDisplayFields(loadPaperFieldsDisplay());
  }, []);

  useEffect(() => {
    if (editingField || pendingFieldsRef.current.size) return;
    const next = initialForm(paper);
    formRef.current = next;
    savedFormRef.current = next;
    setForm(next);
    // 只在服务端论文数据刷新时同步，避免用户正输入时覆盖草稿。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paper]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    formRef.current = { ...formRef.current, [key]: value };
    setForm((prev) => ({ ...prev, [key]: value }));
    setSaveError(null);
  }

  function togglePaperType(type: string) {
    const current = form.paper_types;
    const next = current.includes(type)
      ? current.filter((item) => item !== type)
      : [...current, type];
    update("paper_types", next);
  }

  function toggleProject(projectId: string) {
    const current = form.project_ids;
    const next = current.includes(projectId)
      ? current.filter((id) => id !== projectId)
      : [...current, projectId];
    update("project_ids", next);
  }

  async function saveField(key: keyof FormState) {
    const value = formRef.current[key];
    if (JSON.stringify(value) === JSON.stringify(savedFormRef.current[key]) || pendingFieldsRef.current.has(key)) {
      setEditingField((current) => current === key ? null : current);
      return;
    }
    pendingFieldsRef.current.add(key);
    setSavingField(key);
    const patch: Partial<PaperInput> = key === "keywords"
      ? { keywords: String(value).split(/[,，]/).map((item) => item.trim()).filter(Boolean) }
      : key === "chinese_title" || key === "website_url" || key === "publication_source" || key === "published_at"
        ? { [key]: String(value).trim() || null }
        : { [key]: value };
    try {
      await updatePaperAction(paper.id, patch);
      savedFormRef.current = { ...savedFormRef.current, [key]: value };
      setEditingField((current) => current === key ? null : current);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "自动保存失败，请重试");
    } finally {
      pendingFieldsRef.current.delete(key);
      setSavingField(null);
    }
  }

  function renderField(field: PaperFieldDisplay) {
    if (editingField !== field.key) {
      const value = form[field.key as keyof FormState];
      const display = Array.isArray(value) ? value.join("、") : value;
      return <span className={cn("block min-h-6 whitespace-pre-wrap break-words text-sm select-text", !display && "text-muted-foreground")}>{display || "—"}</span>;
    }
    switch (field.key) {
      case "title":
        return (
          <Input
            value={form.title}
            onChange={(event) => update("title", event.target.value)}
          />
        );
      case "chinese_title":
        return (
          <Input
            value={form.chinese_title}
            onChange={(event) => update("chinese_title", event.target.value)}
          />
        );
      case "website_url":
        return (
          <Input
            value={form.website_url}
            onChange={(event) => update("website_url", event.target.value)}
            placeholder="https://…"
          />
        );
      case "publication_source":
        return (
          <Input
            value={form.publication_source}
            onChange={(event) =>
              update("publication_source", event.target.value)
            }
            placeholder="如 CHI 2026 / arXiv"
          />
        );
      case "published_at":
        return (
          <Input
            value={form.published_at}
            onChange={(event) => update("published_at", event.target.value)}
            placeholder="YYYY-MM"
          />
        );
      case "keywords":
        return (
          <Input
            value={form.keywords}
            onChange={(event) => update("keywords", event.target.value)}
            placeholder="逗号分隔"
          />
        );
      case "paper_types":
        return (
          <div className="flex flex-wrap gap-1.5">
            {DEFAULT_PAPER_TYPES.map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => togglePaperType(type)}
                className={cn(
                  "rounded-md border px-2.5 py-0.5 text-xs font-semibold transition-colors",
                  form.paper_types.includes(type)
                    ? "border-transparent bg-primary text-primary-foreground"
                    : "bg-background text-foreground hover:bg-accent",
                )}
              >
                {type}
              </button>
            ))}
          </div>
        );
      default:
        return null;
    }
  }

  return (
    <div className="space-y-2.5">
      {displayFields
        .filter((field) => field.visible)
        .map((field) => (
          <div key={field.key} onBlurCapture={(event) => { if (editingField === field.key && !event.currentTarget.contains(event.relatedTarget)) void saveField(field.key); }} className="group grid grid-cols-[88px_minmax(0,1fr)] items-start gap-2 py-1.5">
            <Label className="pt-1 text-xs text-muted-foreground">{field.label}</Label>
            <div className="flex min-w-0 items-start gap-1"><div className="min-w-0 flex-1">{renderField(field)}</div><button type="button" onClick={() => editingField === field.key ? void saveField(field.key) : setEditingField(field.key)} aria-label={`编辑${field.label}`} data-tooltip="编辑" className={cn("shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:opacity-100", editingField === field.key ? "opacity-100" : "opacity-0 group-hover:opacity-100")}><Pencil className="h-3.5 w-3.5" /></button></div>
          </div>
        ))}

      <div onBlurCapture={(event) => { if (editingField === "project_ids" && !event.currentTarget.contains(event.relatedTarget)) void saveField("project_ids"); }} className="group grid grid-cols-[88px_minmax(0,1fr)] gap-2 py-1.5">
        <Label className="pt-1 text-xs text-muted-foreground">Project</Label>
        <div className="flex min-w-0 flex-wrap items-start gap-1.5">
          {editingField !== "project_ids" ? <span className="min-w-0 flex-1 select-text text-sm">{projects.filter((project) => form.project_ids.includes(project.id)).map((project) => project.name).join("、") || "—"}</span> : <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
          {projects.map((project) => (
            <button
              key={project.id}
              type="button"
              onClick={() => toggleProject(project.id)}
              className={cn(
                "rounded-md border px-2.5 py-0.5 text-xs font-semibold transition-colors",
                form.project_ids.includes(project.id)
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
          </div>}
          <button type="button" onClick={() => editingField === "project_ids" ? void saveField("project_ids") : setEditingField("project_ids")} aria-label="编辑 Project" data-tooltip="编辑" className={cn("rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:opacity-100", editingField === "project_ids" ? "opacity-100" : "opacity-0 group-hover:opacity-100")}><Pencil className="h-3.5 w-3.5" /></button>
        </div>
      </div>

      {savingField && <p role="status" className="text-xs text-muted-foreground">保存中…</p>}
      {saveError && <p role="alert" className="text-xs text-destructive">{saveError}</p>}
    </div>
  );
}
