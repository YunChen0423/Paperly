import { PaperDiscoverySettings } from "@/components/settings/PaperDiscoverySettings";
import { listDiscoveryTasks } from "@/features/paper-discovery/discovery-service";
import { listProjects } from "@/features/projects/project-service";
import { tryDatabaseReadState } from "@/lib/db/client";
import { DatabaseStaleNotice } from "@/components/ui/database-stale-notice";
import { DatabaseUnavailable } from "@/components/ui/database-unavailable";
import { DiscoverySchemaMissingError } from "@/features/paper-discovery/discovery-errors";

export const dynamic = "force-dynamic";

export default async function PaperDiscoverySettingsPage() {
  const read = await tryDatabaseReadState(async () => {
    try {
      const [tasks, projects] = await Promise.all([listDiscoveryTasks(), listProjects()]);
      return { state: "ready" as const, tasks, projects };
    } catch (error) {
      if (error instanceof DiscoverySchemaMissingError) return { state: "setup-required" as const };
      throw error;
    }
  });
  if (read.unavailable) return <DatabaseUnavailable />;
  if (read.result.state === "setup-required") return <section className="rounded-xl border bg-muted/20 p-5" role="status">
    <h2 className="font-semibold">自动搜论文尚未完成初始化</h2>
    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">数据库尚未创建定时任务表，暂时无法创建或运行任务。完成初始化后即可使用，已有论文和文件夹不受影响。</p>
    <details className="mt-3 text-xs text-muted-foreground">
      <summary className="cursor-pointer">部署说明</summary>
      <p className="mt-2 break-words leading-relaxed">请由部署管理员在 Supabase SQL Editor 中执行仓库内的 supabase/migrations/0004_paper_discovery_tasks.sql，然后刷新此页。</p>
    </details>
  </section>;
  return (
    <div className="space-y-4">
      {read.stale && <DatabaseStaleNotice />}
      <PaperDiscoverySettings
        tasks={read.result.tasks}
        projects={read.result.projects}
        schedulingReady={Boolean(process.env.CRON_SECRET)}
      />
    </div>
  );
}
