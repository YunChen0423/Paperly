"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { BreadcrumbProvider } from "./DetailBreadcrumb";
import { FloatingReadingDock } from "@/components/reading/FloatingReadingDock";

export function AppShell({ children, showLogout }: { children: React.ReactNode; showLogout: boolean }) {
  const pathname = usePathname();
  const isPaperWorkspace = pathname.startsWith("/papers/");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => pathname.startsWith("/papers/"));
  useEffect(() => {
    setSidebarCollapsed(pathname.startsWith("/papers/"));
  }, [pathname]);
  if (pathname === "/login" || pathname.startsWith("/auth/") || pathname === "/floating-reader" || pathname.startsWith("/floating-reader/")) return <>{children}</>;
  return (
    <div className="flex h-screen w-full overflow-hidden">
      <Sidebar collapsed={sidebarCollapsed} onToggle={() => setSidebarCollapsed((value) => !value)} showLogout={showLogout} />
      <BreadcrumbProvider>{(title) => <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <TopBar detailTitle={title} />
        <main className={`min-h-0 min-w-0 flex-1 ${isPaperWorkspace ? "overflow-hidden" : "overflow-auto"}`}>{children}</main>
      </div>}</BreadcrumbProvider>
      <FloatingReadingDock />
    </div>
  );
}
