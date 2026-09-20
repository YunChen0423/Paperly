export default function Loading() {
  return (
    <div role="status" className="mx-auto max-w-6xl space-y-4 p-6" aria-label="页面加载中">
      <div className="h-8 w-48 animate-pulse rounded bg-muted" />
      <div className="h-12 w-full animate-pulse rounded bg-muted" />
      <div className="h-48 w-full animate-pulse rounded bg-muted" />
      <span className="sr-only">页面加载中…</span>
    </div>
  );
}
