"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export function SettingsTabs() {
  const pathname = usePathname();
  return <div role="tablist" aria-label="设置分类" className="flex gap-6 border-b">
    {[
      { href: "/settings", label: "Paper Fields" },
      { href: "/settings/ai-fields", label: "AI Fields" },
      { href: "/settings/discovery", label: "自动搜论文" },
    ].map(tab => {
      const active = tab.href === "/settings" ? pathname === "/settings" || pathname === "/settings/paper-fields" : pathname === tab.href;
      return <Link key={tab.href} href={tab.href} role="tab" aria-selected={active} aria-current={active ? "page" : undefined} className={cn("-mb-px border-b-2 px-1 pb-3 text-sm font-medium transition-colors", active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>{tab.label}</Link>;
    })}
  </div>;
}
