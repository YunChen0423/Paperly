"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { updateReadingStatusAction } from "@/features/papers/paper-actions";
import type { ReadingStatus } from "@/types/paper";
import { cn } from "@/lib/utils";

const STATUSES: ReadingStatus[] = ["To Read", "Reading", "Read", "Archived"];
const STATUS_COLORS: Record<ReadingStatus, string> = {
  "To Read": "border-border bg-background text-muted-foreground",
  Reading: "border-primary/40 bg-primary/10 text-primary",
  Read: "border-primary/25 bg-primary/5 text-foreground",
  Archived: "border-border bg-muted/60 text-muted-foreground",
};

export function ReadingStatusSelect({
  paperId,
  status,
}: {
  paperId: string;
  status: ReadingStatus;
}) {
  const [pending, setPending] = useState(false);
  const [current, setCurrent] = useState(status);
  const [errorMessage, setErrorMessage] = useState("");
  const router = useRouter();
  useEffect(() => { setCurrent(status); }, [status]);

  async function handleChange(value: string) {
    const previous = current;
    setCurrent(value as ReadingStatus);
    setErrorMessage("");
    setPending(true);
    try {
      await updateReadingStatusAction(paperId, value as ReadingStatus);
      router.refresh();
    } catch (error) {
      setCurrent(previous);
      setErrorMessage(error instanceof Error ? error.message : "更新阅读状态失败");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="shrink-0"><Select value={current} onValueChange={handleChange} disabled={pending}>
      <SelectTrigger aria-label="阅读状态" className={cn("h-8 w-[130px] text-xs", STATUS_COLORS[current])}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {STATUSES.map((item) => (
          <SelectItem key={item} value={item} className={STATUS_COLORS[item]}>
            {item}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>{errorMessage && <p role="alert" className="mt-1 text-xs text-destructive">{errorMessage}</p>}</div>
  );
}
