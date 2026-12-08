"use client";

import { useActionState } from "react";
import { requestInvitation } from "./invitation-actions";

export function InvitationRequest({ email = "", expanded = false }: { email?: string; expanded?: boolean }) {
  const [result, action, pending] = useActionState(requestInvitation, { ok: false, message: "" });
  return <details id="invitation-request" open={expanded || undefined} className="mt-6 rounded-md border px-4 py-3">
    <summary className="cursor-pointer text-sm font-medium">还未受邀？申请使用权限</summary>
    <p className="mt-3 text-sm text-muted-foreground">填写下面的信息，我们会通过邮件审核你的申请。提交申请不代表已获得使用权限。</p>
    {result.ok ? <p role="status" className="mt-4 text-sm">{result.message}</p> : <form action={action} className="mt-4 space-y-3">
      <fieldset disabled={pending} className="space-y-3 disabled:opacity-60">
        <label className="block text-sm">邮箱<input name="email" type="email" defaultValue={email} required maxLength={254} autoComplete="email" className="mt-1 w-full rounded-md border bg-background px-3 py-2" /></label>
        <label className="block text-sm">称呼<input name="name" required maxLength={80} autoComplete="name" className="mt-1 w-full rounded-md border bg-background px-3 py-2" /></label>
        <label className="block text-sm">单位 / 研究方向（选填）<input name="affiliation" maxLength={160} className="mt-1 w-full rounded-md border bg-background px-3 py-2" /></label>
        <label className="block text-sm">申请说明<textarea name="reason" required minLength={10} maxLength={2000} rows={4} placeholder="请简单介绍你的使用场景和需求（至少 10 字）" className="mt-1 w-full rounded-md border bg-background px-3 py-2" /></label>
        <p className="text-xs text-muted-foreground">这些信息仅用于使用权限审核，会发送至管理员邮箱。请勿填写密码等敏感信息。</p>
        <button type="submit" className="w-full rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground">{pending ? "正在提交…" : "提交申请"}</button>
      </fieldset>
      {result.message && <p role="alert" className="text-sm text-destructive">{result.message}</p>}
    </form>}
  </details>;
}
