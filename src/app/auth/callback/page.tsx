"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createBrowserClient } from "@supabase/ssr";

export default function AuthCallbackPage() {
  const [message, setMessage] = useState("正在完成登录…");

  useEffect(() => {
    let cancelled = false;
    const finish = async () => {
      const client = createBrowserClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      );
      const query = new URLSearchParams(window.location.search);
      const fragment = new URLSearchParams(window.location.hash.slice(1));
      const authError = query.get("error_description") ?? fragment.get("error_description");
      if (authError) throw new Error(authError);

      const accessToken = fragment.get("access_token");
      const refreshToken = fragment.get("refresh_token");
      const code = query.get("code");
      const tokenHash = query.get("token_hash");
      const type = query.get("type");
      const requestedNext = query.get("next");
      const next = requestedNext?.startsWith("/") && !requestedNext.startsWith("//")
        ? requestedNext
        : "/auth/set-password";
      let error: Error | null = null;
      if (accessToken && refreshToken) {
        ({ error } = await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken }));
      } else if (code) {
        ({ error } = await client.auth.exchangeCodeForSession(code));
      } else if (tokenHash && (type === "invite" || type === "magiclink" || type === "email" || type === "recovery")) {
        ({ error } = await client.auth.verifyOtp({ token_hash: tokenHash, type }));
      } else {
        throw new Error("登录信息不完整");
      }
      if (error) throw error;
      if (cancelled) return;
      window.history.replaceState(null, "", "/auth/callback");
      window.location.replace(next);
    };

    finish().catch(() => {
      if (!cancelled) {
        window.history.replaceState(null, "", "/auth/callback");
        setMessage("登录信息无效或已过期，请重新发送。");
      }
    });
    return () => { cancelled = true; };
  }, []);

  return <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-6">
    <h1 className="text-3xl font-semibold tracking-tight">Paperly</h1>
    <p role="status" className="mt-4 text-sm text-muted-foreground">{message}</p>
    {message !== "正在完成登录…" && <Link href="/login" className="mt-4 text-sm text-primary underline">返回登录</Link>}
  </main>;
}
