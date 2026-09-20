"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function DatabaseUnavailable() {
  const router = useRouter();
  const [retrying, setRetrying] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => router.refresh(), 30000);
    return () => window.clearInterval(timer);
  }, [router]);
  return <div role="alert" className="mx-auto mt-12 max-w-lg rounded-lg border bg-background p-6 text-sm">
    <h1 className="font-semibold">数据暂时无法读取</h1>
    <p className="mt-2 text-muted-foreground">Supabase 暂时拒绝了这次读取。页面会自动重试；已有数据不会被删除或修改。</p>
    <Button className="mt-4" variant="outline" size="sm" disabled={retrying} onClick={() => { setRetrying(true); router.refresh(); window.setTimeout(() => setRetrying(false), 3000); }}>{retrying ? "正在重试…" : "立即重试"}</Button>
  </div>;
}
