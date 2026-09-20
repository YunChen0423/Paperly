"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { usePathname } from "next/navigation";

const BreadcrumbContext = createContext<(title: string | null) => void>(() => {});

export function BreadcrumbProvider({ children }: { children: (title: string | null) => React.ReactNode }) {
  const [title, setTitle] = useState<string | null>(null);
  const pathname = usePathname();
  useEffect(() => setTitle(null), [pathname]);
  return <BreadcrumbContext.Provider value={setTitle}>
    {children(title)}
  </BreadcrumbContext.Provider>;
}

export function useDetailBreadcrumb(title: string) {
  const setTitle = useContext(BreadcrumbContext);
  useEffect(() => {
    setTitle(title);
    return () => setTitle(null);
  }, [setTitle, title]);
}
