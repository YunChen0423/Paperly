"use server";

import { getAdminClient } from "@/lib/db/client";

export type InvitationResult = { ok: boolean; message: string };

export async function requestInvitation(_previous: InvitationResult, form: FormData): Promise<InvitationResult> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const name = String(form.get("name") ?? "").trim();
  const affiliation = String(form.get("affiliation") ?? "").trim();
  const reason = String(form.get("reason") ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
      !name || name.length > 80 || affiliation.length > 160 || reason.length < 10 || reason.length > 2000) {
    return { ok: false, message: "请填写有效邮箱、称呼和 10–2000 字的申请说明。" };
  }
  const key = process.env.RESEND_API_KEY;
  const from = process.env.PAPERLY_INVITE_FROM_EMAIL;
  const to = process.env.PAPERLY_INVITE_REVIEW_EMAIL;
  if (!key || !from || !to) return { ok: false, message: "申请通道暂未开放，请稍后再试。" };
  try {
    const db = getAdminClient();
    const { data: id, error } = await db.rpc("reserve_invitation_request", {
      p_email: email, p_name: name, p_affiliation: affiliation, p_reason: reason,
    });
    if (error) throw new Error("reservation failed");
    if (!id) return { ok: false, message: "申请提交较频繁。如果已成功提交，请等待审核；否则请稍后再试。" };
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": `invitation-${id}` },
      body: JSON.stringify({
        from, to: [to], subject: "Paperly · 新的使用权限申请",
        text: `申请编号：${id}\n邮箱：${email}\n称呼：${name}\n单位 / 研究方向：${affiliation || "未填写"}\n\n申请说明：\n${reason}\n\n请人工审核。通过后使用 scripts/invite-user.mjs 为该邮箱添加会员资格，再通知申请人前往登录页设置密码。此邮件不会自动授予权限。`,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error("notification failed");
    const { error: updateError } = await db.from("invitation_requests").update({ notified_at: new Date().toISOString() }).eq("id", id);
    if (updateError) console.warn("[Paperly invitations] Could not mark notification sent");
    return { ok: true, message: "申请已提交并发送给管理员。审核通过后，我们会通过邮箱联系你，请耐心等待。" };
  } catch {
    return { ok: false, message: "申请暂时未能发送，请 5 分钟后重试。" };
  }
}
