"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { ActionError } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { createProjectAction } from "@/features/projects/project-actions";
import type { Project } from "@/types/project";

export function ProjectList({ projects }: { projects: Project[] }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function create() {
    if (!name.trim()) return;
    setErrorMessage(null);
    setPending(true);
    try {
      await createProjectAction({ name: name.trim(), description: description });
      setOpen(false);
      setName("");
      setDescription("");
    } catch (error) {
      console.error("创建 Project 失败", error);
      setErrorMessage("Project 没有创建。你的输入仍然保留，请检查网络连接后重试。");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-4">
      <Dialog open={open} onOpenChange={(nextOpen) => { setOpen(nextOpen); if (nextOpen) setErrorMessage(null); }}>
        <DialogTrigger asChild>
          <Button>
            <Plus />
            新建 Project
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建 Project</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <ActionError message={errorMessage} retrying={pending} onRetry={() => void create()} />
            <div className="grid gap-1.5">
              <Label htmlFor="project-name">名称</Label>
              <Input
                id="project-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="project-description">描述</Label>
              <Textarea
                id="project-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                rows={3}
              />
            </div>
            <Button onClick={create} disabled={pending || !name.trim()}>
              {pending ? "创建中…" : "创建"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {projects.length === 0 ? (
        <p className="text-sm text-muted-foreground">暂无 Project</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((project) => (
            <Link key={project.id} href={`/projects/${project.id}`} className="block">
              <Card className="h-full transition-colors hover:bg-accent/50">
                <CardHeader>
                  <CardTitle className="text-base">{project.name}</CardTitle>
                  {project.description && (
                    <CardDescription className="line-clamp-2">
                      {project.description}
                    </CardDescription>
                  )}
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
