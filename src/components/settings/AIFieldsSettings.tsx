"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ActionError } from "@/components/ui/action-error";
import { Switch } from "@/components/ui/switch";
import { FieldDefinitionEditor } from "./FieldDefinitionEditor";
import {
  deleteFieldDefinitionAction,
  reorderFieldDefinitionsAction,
  updateFieldDefinitionAction,
} from "@/features/ai-fields/ai-field-actions";
import type { FieldDefinition, FieldDefinitionType } from "@/types/ai-field";

const TYPE_LABEL: Record<FieldDefinitionType, string> = {
  short_text: "短文本",
  long_text: "长文本",
  list: "列表",
};

export function AIFieldsSettings({ fields }: { fields: FieldDefinition[] }) {
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingField, setEditingField] = useState<FieldDefinition | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [retryAction, setRetryAction] = useState<(() => Promise<void>) | null>(null);

  async function runAction(key: string, action: () => Promise<void>, failureMessage: string) {
    setErrorMessage(null);
    setPendingAction(key);
    try {
      await action();
      setRetryAction(null);
    } catch (error) {
      console.error(failureMessage, error);
      setRetryAction(() => () => runAction(key, action, failureMessage));
      setErrorMessage(`${failureMessage}。请检查网络连接后重试。`);
    } finally {
      setPendingAction(null);
    }
  }

  async function toggleEnabled(field: FieldDefinition, enabled: boolean) {
    await runAction(
      `toggle-${field.id}`,
      () => updateFieldDefinitionAction(field.id, { enabled }),
      `更新「${field.name}」失败`,
    );
  }

  async function remove(field: FieldDefinition) {
    const confirmed = window.confirm(
      `确定删除字段「${field.name}」？已有 Paper 中对应的 AI 值不会删除。`,
    );
    if (!confirmed) return;
    await runAction(
      `delete-${field.id}`,
      () => deleteFieldDefinitionAction(field.id),
      `删除「${field.name}」失败`,
    );
  }

  async function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= fields.length) return;
    const next = [...fields];
    [next[index], next[target]] = [next[target], next[index]];
    await runAction(
      `move-${fields[index].id}`,
      () => reorderFieldDefinitionsAction(next.map((field) => field.id)),
      `调整「${fields[index].name}」顺序失败`,
    );
  }

  return (
    <div className="space-y-4">
      <ActionError
        message={errorMessage}
        retrying={pendingAction !== null}
        onRetry={retryAction ? () => void retryAction() : undefined}
      />
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          AI 字段由 FieldDefinition 动态定义，不写死在 Paper Schema 中。
        </p>
        <Button
          size="sm"
          onClick={() => {
            setEditingField(null);
            setEditorOpen(true);
          }}
        >
          <Plus />
          Add Field
        </Button>
      </div>

      {fields.length === 0 ? (
        <p className="text-sm text-muted-foreground">暂无字段</p>
      ) : (
        <div className="space-y-2">
          {fields.map((field, index) => (
            <div
              key={field.id}
              className="flex items-center gap-3 rounded-md border p-3"
            >
              <div className="flex flex-col gap-0.5">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`上移 ${field.name}`}
                  className="h-6 w-6"
                  onClick={() => move(index, -1)}
                  disabled={index === 0 || pendingAction !== null}
                >
                  <ArrowUp className="h-3 w-3" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`下移 ${field.name}`}
                  className="h-6 w-6"
                  onClick={() => move(index, 1)}
                  disabled={index === fields.length - 1 || pendingAction !== null}
                >
                  <ArrowDown className="h-3 w-3" />
                </Button>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{field.name}</span>
                  <Badge variant="outline">{TYPE_LABEL[field.type]}</Badge>
                </div>
                <p className="line-clamp-1 text-xs text-muted-foreground">
                  {field.prompt}
                </p>
              </div>

              <Switch
                checked={field.enabled}
                onCheckedChange={(enabled) => toggleEnabled(field, enabled)}
                disabled={pendingAction !== null}
                aria-label={`${field.enabled ? "停用" : "启用"} ${field.name}`}
              />

              <Button
                variant="ghost"
                size="sm"
                disabled={pendingAction !== null}
                onClick={() => {
                  setEditingField(field);
                  setEditorOpen(true);
                }}
              >
                <Pencil />
                编辑
              </Button>
              <Button variant="ghost" size="sm" disabled={pendingAction !== null} onClick={() => remove(field)}>
                <Trash2 />
                删除
              </Button>
            </div>
          ))}
        </div>
      )}

      <FieldDefinitionEditor
        open={editorOpen}
        onOpenChange={setEditorOpen}
        field={editingField}
      />
    </div>
  );
}
