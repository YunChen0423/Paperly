import { runDueDiscoveryTasks } from "@/features/paper-discovery/discovery-service";

export const maxDuration = 300;

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return request.headers.get("authorization") === `Bearer ${secret}`;
}

async function run(request: Request): Promise<Response> {
  if (!process.env.CRON_SECRET) {
    return Response.json({ error: "CRON_SECRET 未配置" }, { status: 503 });
  }
  if (!authorized(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    return Response.json(await runDueDiscoveryTasks());
  } catch (error) {
    console.error("[paper-discovery] scheduled run failed", error);
    return Response.json(
      { error: error instanceof Error ? error.message : "自动搜论文任务执行失败" },
      { status: 500 },
    );
  }
}

export const GET = run;
export const POST = run;
