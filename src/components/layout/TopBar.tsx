"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function TopBar({ detailTitle }: { detailTitle: string | null }) {
  const pathname = usePathname();
  const paperPage = pathname.startsWith("/papers/");
  const cardPage = pathname.startsWith("/cards/");
  const settingsPage = pathname.startsWith("/settings");
  const searchPage = pathname.startsWith("/search");
  const networkPage = pathname.startsWith("/network");
  const rootLabel = settingsPage ? "Settings" : cardPage ? "Knowledge Cards" : searchPage ? "Full-text Search" : networkPage ? "Citation Network" : "Library";
  const rootHref = settingsPage ? "/settings" : cardPage ? "/cards" : searchPage ? "/search" : networkPage ? "/network" : "/library";
  return (
    <header className="flex h-14 min-w-0 shrink-0 items-center border-b px-6">
      <Link href={rootHref} className="shrink-0 text-sm font-semibold hover:underline">{rootLabel}</Link>
      {(paperPage || cardPage) && detailTitle && <><span className="mx-2 text-muted-foreground">/</span><span className="min-w-0 truncate text-sm text-muted-foreground" data-tooltip={detailTitle}>{detailTitle}</span></>}
    </header>
  );
}
