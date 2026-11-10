"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarClock, Folder, Pencil, Play, Plus, Search, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { ActionError } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  createDiscoveryTaskAction,
  deleteDiscoveryTaskAction,
  runDiscoveryTaskAction,
  setDiscoveryTaskEnabledAction,
  updateDiscoveryTaskAction,
} from "@/features/paper-discovery/discovery-actions";
import type { PaperDiscoveryTask, PaperDiscoveryTaskInput } from "@/types/paper-discovery";
import type { Project } from "@/types/project";
import { beginAiActivity } from "@/lib/ai-activity";

const STATUS_LABEL = {
  idle: "等待首次运行",
  running: "正在运行",
  success: "上次成功",
  failed: "上次失败",
} as const;

function displayTime(value: string | null): string {
  if (!value) return "尚未运行";
  return new Date(value).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function TaskEditor({
  open,
  onOpenChange,
  task,
  projects,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: PaperDiscoveryTask | null;
  projects: Project[];
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [searchPrompt, setSearchPrompt] = useState("");
  const [criteria, setCriteria] = useState("");
  const [projectId, setProjectId] = useState("");
  const [cadenceDays, setCadenceDays] = useState<3 | 7>(7);
  const [paperLimit, setPaperLimit] = useState(5);
  const [enabled, setEnabled] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(task?.name ?? "");
    setSearchPrompt(task?.search_prompt ?? "");
    setCriteria(task?.classification_criteria ?? "");
    setProjectId(task?.project_id ?? projects[0]?.id ?? "");
    setCadenceDays(task?.cadence_days ?? 7);
    setPaperLimit(task?.paper_limit ?? 5);
    setEnabled(task?.enabled ?? true);
    setError(null);
  }, [open, task, projects]);

  async function save() {
    if (!name.trim() || !searchPrompt.trim() || !criteria.trim() || !projectId) return;
    setPending(true);
    setError(null);
    const input: PaperDiscoveryTaskInput = {
      name: name.trim(),
      search_prompt: searchPrompt.trim(),
      classification_criteria: criteria.trim(),
      project_id: projectId,
      cadence_days: cadenceDays,
      paper_limit: paperLimit,
      enabled,
    };
    try {
      if (task) await updateDiscoveryTaskAction(task.id, input);
      else await createDiscoveryTaskAction(input);
      onOpenChange(false);
      router.refresh();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "任务没有保存，请稍后重试");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{task ? "编辑自动搜论文任务" : "新建自动搜论文任务"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <ActionError message={error} retrying={pending} onRetry={() => void save()} />
          <div className="grid gap-1.5">
            <Label htmlFor="discovery-name">任务名称</Label>
            <Input
              id="discovery-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="例如：AI 辅助研究工具"
              maxLength={80}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="discovery-prompt">搜索提示词</Label>
            <Textarea
              id="discovery-prompt"
              value={searchPrompt}
              onChange={(event) => setSearchPrompt(event.target.value)}
              rows={4}
              maxLength={2000}
              placeholder="描述你想持续关注的研究主题。可以写自然语言，AI 会转换为学术检索式。"
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="discovery-criteria">分类与筛选标准</Label>
            <Textarea
              id="discovery-criteria"
              value={criteria}
              onChange={(event) => setCriteria(event.target.value)}
              rows={5}
              maxLength={3000}
              placeholder="例如：必须包含真实用户研究；排除纯算法论文；优先 HCI 顶会和近两年工作。"
            />
            <p className="text-xs text-muted-foreground">AI 会逐篇核对标题、摘要、关键词和来源；证据不足的论文不会加入。</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="grid gap-1.5 sm:col-span-1">
              <Label>目标 Project</Label>
              <Select value={projectId} onValueChange={setProjectId}>
                <SelectTrigger aria-label="目标 Project"><SelectValue placeholder="选择 Project" /></SelectTrigger>
                <SelectContent>
                  {projects.map((project) => <SelectItem key={project.id} value={project.id}>{project.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>运行频率</Label>
              <Select value={String(cadenceDays)} onValueChange={(value) => setCadenceDays(Number(value) as 3 | 7)}>
                <SelectTrigger aria-label="运行频率"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="3">每 3 天</SelectItem>
                  <SelectItem value="7">每周</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="discovery-limit">每次数量</Label>
              <Input
                id="discovery-limit"
                type="number"
                min={1}
                max={20}
                value={paperLimit}
                onChange={(event) => setPaperLimit(Math.max(1, Math.min(20, Number(event.target.value) || 1)))}
              />
            </div>
          </div>
          <div className="flex items-center justify-between rounded-md border p-3">
            <div>
              <Label htmlFor="discovery-enabled">启用定时任务</Label>
              <p className="text-xs text-muted-foreground">关闭后仍保留设置，也可以手动运行。</p>
            </div>
            <Switch id="discovery-enabled" checked={enabled} onCheckedChange={setEnabled} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" disabled={pending} onClick={() => onOpenChange(false)}>取消</Button>
          <Button
            disabled={pending || projects.length === 0 || !name.trim() || !searchPrompt.trim() || !criteria.trim() || !projectId}
            onClick={() => void save()}
          >
            {pending ? "保存中…" : "保存任务"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PaperDiscoverySettings({
  tasks,
  projects,
  schedulingReady,
}: {
  tasks: PaperDiscoveryTask[];
  projects: Project[];
  schedulingReady: boolean;
}) {
  const router = useRouter();
  const projectNames = useMemo(() => new Map(projects.map((project) => [project.id, project.name])), [projects]);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<PaperDiscoveryTask | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function perform(id: string, action: () => Promise<void>) {
    setPendingId(id);
    setError(null);
    setMessage(null);
    try {
      await action();
      router.refresh();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "操作失败，请稍后重试");
    } finally {
      setPendingId(null);
    }
  }

  async function runNow(task: PaperDiscoveryTask) {
    setPendingId(task.id);
    setError(null);
    setMessage(null);
    const endActivity = beginAiActivity("筛选推荐论文");
    try {
      const result = await runDiscoveryTaskAction(task.id);
      setMessage(`「${task.name}」已检查 ${result.considered} 篇候选，新增 ${result.added} 篇，跳过重复 ${result.skippedDuplicates} 篇。`);
      router.refresh();
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : "任务运行失败，请稍后重试");
    } finally {
      endActivity();
      setPendingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <ActionError message={error} retrying={pendingId !== null} />
      {message && <p role="status" className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800">{message}</p>}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold">自动搜论文</h2>
          <p className="mt-1 text-sm text-muted-foreground">按你的提示词定期检索，由 AI 依据标准筛选并自动加入指定 Project。</p>
        </div>
        <Button
          size="sm"
          disabled={projects.length === 0}
          onClick={() => { setEditingTask(null); setEditorOpen(true); }}
        >
          <Plus />新建任务
        </Button>
      </div>

      {!schedulingReady && (
        <div role="status" className="rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          定时调度尚未启用：请在部署环境配置 <code className="font-mono">CRON_SECRET</code>。在此之前仍可使用“立即运行”验证任务。
        </div>
      )}

      {projects.length === 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          请先在 Projects 中创建一个目标文件夹，再设置自动搜论文任务。
        </div>
      )}

      {tasks.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center">
          <Search className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 font-medium">还没有自动搜论文任务</p>
          <p className="mt-1 text-sm text-muted-foreground">创建后可先“立即运行”验证结果，再交给定时调度。</p>
        </div>
      ) : (
        <div className="space-y-3">
          {tasks.map((task) => {
            const pending = pendingId === task.id;
            return (
              <article key={task.id} className="rounded-lg border p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-medium">{task.name}</h3>
                      <Badge variant={task.last_status === "failed" ? "destructive" : task.last_status === "success" ? "secondary" : "outline"}>
                        {STATUS_LABEL[task.last_status]}
                      </Badge>
                      {!task.enabled && <Badge variant="outline">已暂停</Badge>}
                    </div>
                    <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{task.search_prompt}</p>
                    <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1"><Folder className="h-3.5 w-3.5" />{projectNames.get(task.project_id) ?? "Project 已删除"}</span>
                      <span className="inline-flex items-center gap-1"><CalendarClock className="h-3.5 w-3.5" />每 {task.cadence_days} 天 · 每次最多 {task.paper_limit} 篇</span>
                      <span>上次：{displayTime(task.last_run_at)}</span>
                      {task.enabled && <span>下次：{displayTime(task.next_run_at)}</span>}
                    </div>
                    {task.last_status === "success" && (
                      <p className="mt-2 text-xs text-muted-foreground">上次检查 {task.last_considered_count} 篇，新增 {task.last_added_count} 篇。</p>
                    )}
                    {task.last_error && <p role="alert" className="mt-2 text-xs text-destructive">{task.last_error}</p>}
                  </div>
                  <Switch
                    checked={task.enabled}
                    disabled={pendingId !== null}
                    onCheckedChange={(enabled) => void perform(task.id, () => setDiscoveryTaskEnabledAction(task.id, enabled))}
                    aria-label={`${task.enabled ? "暂停" : "启用"} ${task.name}`}
                  />
                </div>
                <div className="mt-4 flex flex-wrap gap-2 border-t pt-3">
                  <Button size="sm" onClick={() => void runNow(task)} disabled={pendingId !== null || task.last_status === "running"}>
                    <Play />{pending ? "运行中…" : "立即运行"}
                  </Button>
                  <Button variant="outline" size="sm" disabled={pendingId !== null} onClick={() => { setEditingTask(task); setEditorOpen(true); }}>
                    <Pencil />编辑
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={pendingId !== null}
                    onClick={() => {
                      if (window.confirm(`确定删除任务「${task.name}」？已经加入 Project 的论文不会删除。`)) {
                        void perform(task.id, () => deleteDiscoveryTaskAction(task.id));
                      }
                    }}
                  >
                    <Trash2 />删除
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <TaskEditor open={editorOpen} onOpenChange={setEditorOpen} task={editingTask} projects={projects} />
    </div>
  );
}
