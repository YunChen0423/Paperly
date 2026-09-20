export function DatabaseStaleNotice() {
  return <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
    Supabase 数据服务暂时不稳定，当前显示最近 5 分钟内的缓存。请稍后刷新确认最新内容；编辑前留意数据是否已更新。
  </p>;
}
