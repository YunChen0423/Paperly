"use client";

import { LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";

const errorMessages: Record<string, string> = {
  credentials: "邮箱或密码不正确。如忘记密码，请使用下方的重置功能。",
  session: "登录会话已过期，请重新登录。",
  email: "请输入有效邮箱。",
  callback: "登录链接无效或已过期，请重新发送。",
  "not-invited": "此账号尚未获得 Paperly 使用权限。",
  unconfirmed: "邮箱尚未确认，请先完成邮箱验证。",
  unavailable: "登录服务暂时无法连接，请稍后再试。",
};

export function LoginFields({ initialError }: { initialError?: string }) {
  const { pending } = useFormStatus();
  const [slow, setSlow] = useState(false);
  const [visibleError, setVisibleError] = useState(initialError);

  useEffect(() => {
    if (!pending) {
      setSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setSlow(true), 2500);
    return () => window.clearTimeout(timer);
  }, [pending]);

  return (
    <fieldset
      disabled={pending}
      onChangeCapture={() => setVisibleError(undefined)}
      className="space-y-3 disabled:cursor-wait disabled:opacity-75"
    >
      <label htmlFor="email" className="block text-sm font-medium">邮箱</label>
      <input
        id="email"
        name="email"
        type="email"
        required
        autoComplete="email"
        className="w-full rounded-md border bg-background px-3 py-2 text-sm"
      />
      <label htmlFor="password" className="block text-sm font-medium">密码</label>
      <input
        id="password"
        name="password"
        type="password"
        required
        autoComplete="current-password"
        className="w-full rounded-md border bg-background px-3 py-2 text-sm"
      />
      <button
        type="submit"
        aria-disabled={pending}
        className="flex w-full items-center justify-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition-opacity disabled:cursor-wait"
      >
        {pending && <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />}
        {pending ? "正在登录…" : "登录"}
      </button>
      <p
        aria-live="polite"
        className={`text-center text-xs text-muted-foreground transition-opacity ${pending ? "opacity-100" : "opacity-0"}`}
      >
        {slow ? "网络响应稍慢，仍在安全验证，请稍候" : "正在验证账号并载入资料库，请稍候"}
      </p>
      {visibleError && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessages[visibleError] ?? "登录失败，请重试。"}
        </p>
      )}
    </fieldset>
  );
}
