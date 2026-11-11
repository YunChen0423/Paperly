"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Library,
  StickyNote,
  Folder,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  Search,
  Network,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { signOutAction } from "@/app/login/actions";
import { FloatingReadingDock } from "@/components/reading/FloatingReadingDock";

const mainItems = [
  { href: "/library", label: "Library", icon: Library },
  { href: "/cards", label: "Knowledge Cards", icon: StickyNote },
  { href: "/projects", label: "Projects", icon: Folder },
  { href: "/search", label: "Full-text Search", icon: Search, developing: true },
  { href: "/network", label: "Citation Network", icon: Network, developing: true },
];

export function Sidebar({ collapsed, onToggle, showLogout }: { collapsed: boolean; onToggle: () => void; showLogout: boolean }) {
  const pathname = usePathname();
  const footerItemClass = cn(
    "flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-[13px] font-medium transition-colors",
    collapsed && "justify-center",
  );

  const isActive = (href: string) =>
    href === "/library"
      ? pathname === "/library" || pathname === "/"
      : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <aside className={cn("flex shrink-0 flex-col border-r bg-muted/30", collapsed ? "w-14" : "w-56")}>
      <div className={cn("flex shrink-0 items-center border-b", collapsed ? "flex-col gap-2 py-3" : "h-14 justify-between px-3")}>
        <div className="flex items-center gap-2">
          {!collapsed && <span className="font-semibold">Paperly</span>}
          <FloatingReadingDock collapsed={collapsed} />
        </div>
        <button type="button" onClick={onToggle} aria-label={collapsed ? "展开目录栏" : "收起目录栏"} data-tooltip={collapsed ? "展开目录栏" : "收起目录栏"} className="rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground">
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
      </div>

      <nav aria-label="主目录" className={cn("flex min-h-0 flex-1 flex-col", collapsed ? "p-2" : "p-3")}>
        <div className="space-y-1">
          {mainItems.map((item) => {
            const Icon = item.icon;
            return <Link
              key={item.href}
              href={item.href}
              data-tooltip={collapsed ? `${item.label}${item.developing ? " · 开发中" : ""}` : undefined}
              aria-label={collapsed ? `${item.label}${item.developing ? " · 开发中" : ""}` : undefined}
              className={cn(
                "flex items-center gap-2 rounded-md px-2 py-2 text-sm font-medium transition-colors",
                collapsed && "justify-center",
                isActive(item.href) ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && <><span className="min-w-0 flex-1 text-[13px]">{item.label}</span>{item.developing && <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">开发中</span>}</>}
            </Link>;
          })}
        </div>
      </nav>
      <nav aria-label="设置" className={cn("space-y-1 border-t", collapsed ? "p-2" : "p-3")}>
        <Link href="/settings" data-tooltip={collapsed ? "Settings" : undefined} aria-label={collapsed ? "Settings" : undefined} className={cn(footerItemClass, isActive("/settings") ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground")}>
          <Settings className="h-4 w-4 shrink-0" />
          {!collapsed && "Settings"}
        </Link>
        {showLogout && <form action={signOutAction}>
          <button type="submit" data-tooltip={collapsed ? "Sign out" : undefined} aria-label={collapsed ? "Sign out" : undefined}
            className={cn(footerItemClass, "text-muted-foreground hover:bg-accent hover:text-foreground")}>
            <LogOut className="h-4 w-4 shrink-0" />{!collapsed && "Sign out"}
          </button>
        </form>}
      </nav>
    </aside>
  );
}
