"use client";

import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="mx-auto max-w-xl space-y-3 p-6">
      <h1 className="text-xl font-semibold">页面暂时无法加载</h1>
      <p className="text-sm text-muted-foreground">
        数据服务可能短暂不可用。请稍后重试；未完成的上传不会自动重复提交。
      </p>
      <Button onClick={reset}>重试加载</Button>
    </div>
  );
}
