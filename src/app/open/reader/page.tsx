import Link from "next/link";
import { BookOpen, Download } from "lucide-react";

export const dynamic = "force-dynamic";

export default function DesktopReaderFallbackPage() {
  return <main className="flex min-h-screen items-center justify-center bg-muted/30 px-5 py-10">
    <section className="w-full max-w-md rounded-2xl border bg-background p-7 shadow-sm">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-violet-600 text-white">
        <BookOpen className="h-6 w-6" />
      </div>
      <h1 className="mt-5 text-2xl font-semibold">安装 Paperly Desktop Reader</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        如果桌面工具已安装，这个链接会直接打开阅读浮窗。尚未安装时，请先下载 macOS 版本。
      </p>
      <a
        href="/downloads/Paperly-Companion-macOS.zip"
        download
        className="mt-6 flex h-10 w-full items-center justify-center gap-2 rounded-md bg-violet-600 px-4 text-sm font-medium text-white hover:bg-violet-700"
      >
        <Download className="h-4 w-4" />
        下载 macOS 版
      </a>
      <Link href="/library" className="mt-3 flex h-10 w-full items-center justify-center rounded-md border px-4 text-sm font-medium hover:bg-accent">
        返回 Paperly 网页版
      </Link>
      <p className="mt-5 text-xs leading-relaxed text-muted-foreground">
        Universal Link 将在 Apple Developer 配置完成后自动启用；当前测试版仍使用 Paperly 自定义链接。
      </p>
    </section>
  </main>;
}
