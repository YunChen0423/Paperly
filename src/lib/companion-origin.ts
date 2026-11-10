// Render's Node request URL can contain 0.0.0.0:10000 behind its proxy.
// Never use that internal origin for links handed to the desktop application.
export function companionOrigin(requestUrl: string): string {
  if (process.env.NODE_ENV !== "production") return new URL(requestUrl).origin;
  const configured = process.env.RENDER_EXTERNAL_URL || process.env.NEXT_PUBLIC_SITE_URL;
  if (!configured) throw new Error("Configure RENDER_EXTERNAL_URL or NEXT_PUBLIC_SITE_URL for the desktop reader");
  const url = new URL(configured);
  if (url.protocol !== "https:" || /^(localhost|0\.0\.0\.0|127\..*|\[::1\])$/i.test(url.hostname)) {
    throw new Error("Desktop reader requires a public HTTPS site URL in production");
  }
  return url.origin;
}
