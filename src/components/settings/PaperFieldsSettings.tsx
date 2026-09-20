"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  loadPaperFieldsDisplay,
  resetPaperFieldsDisplay,
  savePaperFieldsDisplay,
  type PaperFieldDisplay,
} from "@/lib/paper-fields-config";

export function PaperFieldsSettings() {
  const [fields, setFields] = useState<PaperFieldDisplay[]>(() =>
    loadPaperFieldsDisplay(),
  );

  function update(next: PaperFieldDisplay[]) {
    setFields(next);
    savePaperFieldsDisplay(next);
  }

  function toggleVisible(index: number) {
    const next = [...fields];
    next[index] = { ...next[index], visible: !next[index].visible };
    update(next);
  }

  function rename(index: number, label: string) {
    const next = [...fields];
    next[index] = { ...next[index], label };
    update(next);
  }

  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= fields.length) return;
    const next = [...fields];
    [next[index], next[target]] = [next[target], next[index]];
    update(next);
  }

  function reset() {
    resetPaperFieldsDisplay();
    setFields(loadPaperFieldsDisplay());
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          只修改展示层，不删除底层字段数据（保存在本地浏览器）。
        </p>
        <Button variant="outline" size="sm" onClick={reset}>
          <RotateCcw />
          重置
        </Button>
      </div>

      <div className="space-y-2">
        {fields.map((field, index) => (
          <div
            key={field.key}
            className="flex items-center gap-3 rounded-md border p-3"
          >
            <div className="flex flex-col gap-0.5">
              <Button
                variant="ghost"
                size="icon"
                aria-label={`上移 ${field.label}`}
                className="h-6 w-6"
                onClick={() => move(index, -1)}
                disabled={index === 0}
              >
                <ArrowUp className="h-3 w-3" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`下移 ${field.label}`}
                className="h-6 w-6"
                onClick={() => move(index, 1)}
                disabled={index === fields.length - 1}
              >
                <ArrowDown className="h-3 w-3" />
              </Button>
            </div>

            <Switch
              checked={field.visible}
              onCheckedChange={() => toggleVisible(index)}
            />

            <Input
              value={field.label}
              onChange={(event) => rename(index, event.target.value)}
              className="max-w-xs"
            />
          </div>
        ))}
      </div>
    </div>
  );
}
