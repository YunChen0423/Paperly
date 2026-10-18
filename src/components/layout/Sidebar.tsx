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

const mainItems = [
  { href: "/library", label: "Library", icon: Library },
  { href: "/search", label: "全文搜索", icon: Search },
  { href: "/network", label: "引用网络", icon: Network },
  { href: "/cards", label: "Knowledge Cards", icon: StickyNote },
  { href: "/projects", label: "Projects", icon: Folder },
];

export function Sidebar({ collapsed, onToggle, showLogout }: { collapsed: boolean; onToggle: () => void; showLogout: boolean }) {
  const pathname = usePathname();

  const isActive = (href: string) =>
    href === "/library"
      ? pathname === "/library" || pathname === "/"
      : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <aside className={cn("flex shrink-0 flex-col border-r bg-muted/30", collapsed ? "w-14" : "w-56")}>
      <div className={cn("flex h-14 items-center border-b", collapsed ? "justify-center" : "justify-between px-3")}>
        {!collapsed && <span className="font-semibold">Paperly</span>}
        <button type="button" onClick={onToggle} aria-label={collapsed ? "展开目录栏" : "收起目录栏"} title={collapsed ? "展开目录栏" : "收起目录栏"} className="rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground">
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
      </div>

      <nav aria-label="主目录" className={cn("flex-1 space-y-1", collapsed ? "p-2" : "p-3")}>
        {mainItems.map((item) => {
          const Icon = item.icon;
          return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={collapsed ? item.label : undefined}
                  aria-label={collapsed ? item.label : undefined}
                  className={cn(
                    "flex items-center gap-2 rounded-md px-2 py-2 text-sm font-medium transition-colors",
                    collapsed && "justify-center",
                    isActive(item.href)
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {!collapsed && item.label}
                </Link>
          );
        })}
      </nav>
      <nav aria-label="设置" className={cn("border-t", collapsed ? "p-2" : "p-3")}>
        <Link href="/settings" title={collapsed ? "Settings" : undefined} aria-label={collapsed ? "Settings" : undefined} className={cn("flex items-center gap-2 rounded-md px-2 py-2 text-sm font-medium transition-colors", collapsed && "justify-center", isActive("/settings") ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground")}>
          <Settings className="h-4 w-4" />
          {!collapsed && "Settings"}
        </Link>
        {showLogout && <form action={signOutAction}>
          <button type="submit" title={collapsed ? "退出登录" : undefined} aria-label={collapsed ? "退出登录" : undefined}
            className={cn("mt-1 flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm text-muted-foreground hover:bg-accent hover:text-foreground", collapsed && "justify-center")}>
            <LogOut className="h-4 w-4" />{!collapsed && "退出登录"}
          </button>
        </form>}
      </nav>
    </aside>
  );
}
