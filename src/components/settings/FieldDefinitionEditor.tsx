"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ActionError } from "@/components/ui/action-error";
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
  createFieldDefinitionAction,
  updateFieldDefinitionAction,
} from "@/features/ai-fields/ai-field-actions";
import type { FieldDefinition, FieldDefinitionType } from "@/types/ai-field";

const TYPE_LABEL: Record<FieldDefinitionType, string> = {
  short_text: "短文本",
  long_text: "长文本",
  list: "列表",
};

export function FieldDefinitionEditor({
  open,
  onOpenChange,
  field,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  field?: FieldDefinition | null;
}) {
  const [name, setName] = useState("");
  const [prompt, setPrompt] = useState("");
  const [type, setType] = useState<FieldDefinitionType>("short_text");
  const [enabled, setEnabled] = useState(true);
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(field?.name ?? "");
      setPrompt(field?.prompt ?? "");
      setType(field?.type ?? "short_text");
      setEnabled(field?.enabled ?? true);
      setErrorMessage(null);
    }
  }, [open, field]);

  async function save() {
    if (!name.trim() || !prompt.trim()) return;
    setErrorMessage(null);
    setPending(true);
    try {
      const input = { name: name.trim(), prompt: prompt.trim(), type, enabled };
      if (field) {
        await updateFieldDefinitionAction(field.id, input);
      } else {
        await createFieldDefinitionAction(input);
      }
      onOpenChange(false);
    } catch (error) {
      console.error("保存字段失败", error);
      setErrorMessage("字段没有保存。你的输入仍然保留，请检查网络连接后重试。");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{field ? "编辑字段" : "新增字段"}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <ActionError message={errorMessage} retrying={pending} onRetry={() => void save()} />
          <div className="grid gap-1.5">
            <Label>名称</Label>
            <Input value={name} onChange={(event) => setName(event.target.value)} />
          </div>

          <div className="grid gap-1.5">
            <Label>Prompt</Label>
            <Textarea
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              rows={5}
            />
          </div>

          <div className="grid gap-1.5">
            <Label>类型</Label>
            <Select value={type} onValueChange={(value) => setType(value as FieldDefinitionType)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(TYPE_LABEL) as FieldDefinitionType[]).map((key) => (
                  <SelectItem key={key} value={key}>
                    {TYPE_LABEL[key]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center justify-between">
            <Label>启用</Label>
            <Switch checked={enabled} onCheckedChange={setEnabled} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" disabled={pending} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button onClick={save} disabled={pending || !name.trim() || !prompt.trim()}>
            {pending ? "保存中…" : "保存"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
