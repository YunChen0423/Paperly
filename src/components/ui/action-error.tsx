"use client";

import { Button } from "@/components/ui/button";

export function ActionError({
  message,
  onRetry,
  retrying = false,
}: {
  message: string | null;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  if (!message) return null;

  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
    >
      <span>{message}</span>
      {onRetry ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 border-destructive/30 bg-background px-2 text-destructive hover:bg-destructive/10 hover:text-destructive"
          disabled={retrying}
          onClick={onRetry}
        >
          {retrying ? "重试中…" : "重试"}
        </Button>
      ) : null}
    </div>
  );
}
