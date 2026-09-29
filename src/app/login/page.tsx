import { sendPasswordReset, signInWithPassword } from "./actions";

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<{ reset?: string; error?: string; reason?: string }>;
}) {
  const query = await searchParams;
  return <div className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-6">
    <h1 className="text-3xl font-semibold tracking-tight">Paperly</h1>
    <p className="mt-2 text-sm text-muted-foreground">使用受邀邮箱和密码登录。</p>
    <form action={signInWithPassword} className="mt-8 space-y-3">
      <label htmlFor="email" className="block text-sm font-medium">邮箱</label>
      <input id="email" name="email" type="email" required autoComplete="email"
        className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
      <label htmlFor="password" className="block text-sm font-medium">密码</label>
      <input id="password" name="password" type="password" required autoComplete="current-password"
        className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
      <button className="w-full rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground">
        登录
      </button>
    </form>
    {query.error === "credentials" && <p role="alert" className="mt-4 text-sm text-destructive">邮箱或密码不正确。</p>}
    {query.error === "session" && <p role="alert" className="mt-4 text-sm text-destructive">登录会话已过期，请重新登录。</p>}
    {query.error === "email" && <p role="alert" className="mt-4 text-sm text-destructive">请输入有效邮箱。</p>}
    {query.error === "send" && <p role="alert" className="mt-4 text-sm text-destructive">
      {query.reason === "over_email_send_rate_limit"
        ? "密码邮件发送过于频繁，请稍后再试。"
        : "密码邮件暂时未能发送，请稍后重试。"}
    </p>}
    {query.error === "callback" && <p role="alert" className="mt-4 text-sm text-destructive">登录链接无效或已过期，请重新发送。</p>}
    {query.error === "not-invited" && <p role="alert" className="mt-4 text-sm text-destructive">此账号尚未获得 Paperly 使用权限。</p>}
    <details className="mt-6 rounded-md border px-4 py-3">
      <summary className="cursor-pointer text-sm font-medium">首次设置或忘记密码</summary>
      <form action={sendPasswordReset} className="mt-4 space-y-3">
        <label htmlFor="reset-email" className="block text-sm font-medium">受邀邮箱</label>
        <input id="reset-email" name="email" type="email" required autoComplete="email"
          className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
        <button className="w-full rounded-md border px-3 py-2 text-sm font-medium">
          发送设置密码邮件
        </button>
      </form>
    </details>
    {query.reset === "1" && <p role="status" className="mt-4 text-sm">如果邮箱已受邀，请查看收件箱中的设置密码邮件。</p>}
  </div>;
}
