"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { BreadcrumbProvider } from "./DetailBreadcrumb";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => pathname.startsWith("/papers/"));
  useEffect(() => {
    setSidebarCollapsed(pathname.startsWith("/papers/"));
  }, [pathname]);
  return (
    <div className="flex h-screen w-full overflow-hidden">
      <Sidebar collapsed={sidebarCollapsed} onToggle={() => setSidebarCollapsed((value) => !value)} />
      <BreadcrumbProvider>{(title) => <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <TopBar detailTitle={title} />
        <main className="min-h-0 min-w-0 flex-1 overflow-auto">{children}</main>
      </div>}</BreadcrumbProvider>
    </div>
  );
}
