import "server-only";
import nodemailer from "nodemailer";

export function invitationMailConfigured() {
  return Boolean(process.env.PAPERLY_INVITE_REVIEW_EMAIL && (
    (process.env.PAPERLY_SMTP_USER && process.env.PAPERLY_SMTP_PASSWORD) ||
    (process.env.RESEND_API_KEY && process.env.PAPERLY_INVITE_FROM_EMAIL)
  ));
}

export async function sendInvitationMail(id: string, text: string) {
  const to = process.env.PAPERLY_INVITE_REVIEW_EMAIL!;
  const subject = "Paperly · 新的使用权限申请";
  const user = process.env.PAPERLY_SMTP_USER;
  const pass = process.env.PAPERLY_SMTP_PASSWORD;
  if (user && pass) {
    const port = Number(process.env.PAPERLY_SMTP_PORT || 465);
    if (![465, 587].includes(port)) throw new Error("Unsupported SMTP port");
    const transport = nodemailer.createTransport({
      host: process.env.PAPERLY_SMTP_HOST || "smtp.qq.com", port,
      secure: port === 465, requireTLS: true,
      auth: { user, pass }, connectionTimeout: 15000,
      greetingTimeout: 15000, socketTimeout: 20000,
    });
    const result = await transport.sendMail({
      from: { name: "Paperly", address: user }, to, subject, text,
    });
    if (!result.accepted.length) throw new Error("SMTP recipient rejected");
    return;
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `invitation-${id}` },
    body: JSON.stringify({ from: process.env.PAPERLY_INVITE_FROM_EMAIL, to: [to], subject, text }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("Notification failed");
}
