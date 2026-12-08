"use client";

import { InvitationRequest } from "./invitation-request";
import { useState, useTransition } from "react";
import {
  sendPasswordSetupOtp,
  verifyPasswordSetupOtp,
  type PasswordSetupResult,
} from "./actions";

const messages: Record<NonNullable<PasswordSetupResult["error"]>, string> = {
  email: "请输入有效邮箱。",
  weak: "密码需要至少 10 位，并包含字母和数字。",
  mismatch: "两次输入的密码不一致。",
  "not-invited": "此邮箱尚未获得 Paperly 使用权限。",
  "rate-limit": "验证码发送过于频繁，请稍后再试。配置自定义邮件服务后可提高额度。",
  send: "验证码暂时未能发送，请稍后重试。",
  code: "验证码不正确或已过期，请检查后重试。",
  save: "密码暂时无法保存，请稍后重试。",
};

export function PasswordSetupFlow() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [token, setToken] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [result, setResult] = useState<PasswordSetupResult | null>(null);
  const [pending, startTransition] = useTransition();

  const formData = () => {
    const data = new FormData();
    data.set("email", email);
    data.set("password", password);
    data.set("passwordConfirmation", confirmation);
    data.set("token", token);
    return data;
  };

  const sendCode = () => startTransition(async () => {
    const next = await sendPasswordSetupOtp(formData());
    setResult(next);
    if (next.ok) setCodeSent(true);
  });

  const verifyCode = () => startTransition(async () => {
    setResult(await verifyPasswordSetupOtp(formData()));
  });

  if (result?.error === "not-invited") return <div className="mt-4 space-y-3">
    <p className="text-sm text-muted-foreground">此邮箱尚未受邀，请先提交使用权限申请。</p>
    <InvitationRequest key={email} email={email} expanded />
    <button type="button" onClick={() => setResult(null)} className="text-sm underline">使用其他邮箱</button>
  </div>;

  return <div className="mt-4 space-y-3">
    <label htmlFor="setup-email" className="block text-sm font-medium">受邀邮箱</label>
    <input id="setup-email" type="email" required autoComplete="email" value={email}
      disabled={codeSent || pending} onChange={(event) => setEmail(event.target.value)}
      className="w-full rounded-md border bg-background px-3 py-2 text-sm disabled:opacity-70" />
    <label htmlFor="setup-password" className="block text-sm font-medium">新密码</label>
    <input id="setup-password" type="password" required minLength={10} autoComplete="new-password"
      value={password} disabled={codeSent || pending} onChange={(event) => setPassword(event.target.value)}
      className="w-full rounded-md border bg-background px-3 py-2 text-sm disabled:opacity-70" />
    <label htmlFor="setup-confirmation" className="block text-sm font-medium">确认密码</label>
    <input id="setup-confirmation" type="password" required minLength={10} autoComplete="new-password"
      value={confirmation} disabled={codeSent || pending} onChange={(event) => setConfirmation(event.target.value)}
      className="w-full rounded-md border bg-background px-3 py-2 text-sm disabled:opacity-70" />

    {!codeSent ? <button type="button" disabled={pending} onClick={sendCode}
      className="w-full rounded-md border px-3 py-2 text-sm font-medium disabled:opacity-60">
      {pending ? "正在发送…" : "发送邮箱验证码"}
    </button> : <>
      <p className="text-sm text-muted-foreground">验证码已发送，请输入邮件中的完整数字验证码。</p>
      <label htmlFor="setup-token" className="block text-sm font-medium">邮箱验证码</label>
      <input id="setup-token" type="text" required inputMode="numeric" autoComplete="one-time-code"
        pattern="[0-9]{6,12}" maxLength={12} value={token} disabled={pending}
        onChange={(event) => setToken(event.target.value.replace(/\D/g, "").slice(0, 12))}
        className="w-full rounded-md border bg-background px-3 py-2 text-center text-lg tracking-[0.35em]" />
      <button type="button" disabled={pending || token.length < 6} onClick={verifyCode}
        className="w-full rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60">
        {pending ? "正在验证…" : "验证并保存密码"}
      </button>
      <button type="button" disabled={pending} onClick={() => {
        setCodeSent(false);
        setToken("");
        setResult(null);
      }} className="w-full text-sm text-muted-foreground underline">
        修改邮箱或密码
      </button>
    </>}
    {result?.error && <p role="alert" className="text-sm text-destructive">{messages[result.error]}</p>}
  </div>;
}
