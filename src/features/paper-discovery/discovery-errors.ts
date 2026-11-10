export class DiscoverySchemaMissingError extends Error {
  constructor() {
    super("自动搜论文尚未完成数据库初始化，请先应用 paper_discovery_tasks 迁移。");
    this.name = "DiscoverySchemaMissingError";
  }
}

export function isDiscoverySchemaMissing(error: { code?: string; message?: string }): boolean {
  return (error.code === "PGRST205" || error.code === "42P01")
    && Boolean(error.message?.includes("paper_discovery_tasks"));
}
