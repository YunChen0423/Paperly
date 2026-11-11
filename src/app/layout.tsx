import type { Metadata } from "next";
import "./globals.css";
import { AppShell } from "@/components/layout/AppShell";
import { authEnabled } from "@/lib/auth/server";
import { TooltipSystem } from "@/components/ui/TooltipSystem";
import { PaperImportProvider } from "@/components/papers/PaperImportProvider";

export const metadata: Metadata = {
  title: "Paperly",
  description: "个人 AI 论文管理与阅读工具",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen antialiased">
        <PaperImportProvider><AppShell showLogout={authEnabled()}>{children}</AppShell></PaperImportProvider>
        <TooltipSystem />
      </body>
    </html>
  );
}
