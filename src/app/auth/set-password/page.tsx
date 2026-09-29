import { setPassword, signOutAction } from "@/app/login/actions";

export default async function SetPasswordPage({ searchParams }: {
  searchParams: Promise<{ error?: string; reason?: string }>;
}) {
  const query = await searchParams;
  return <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-6">
    <h1 className="text-3xl font-semibold tracking-tight">设置密码</h1>
    <p className="mt-2 text-sm text-muted-foreground">
      密码至少 10 位，并同时包含字母和数字。设置完成后才能进入 Paperly。
    </p>
    <form action={setPassword} className="mt-8 space-y-3">
      <label htmlFor="password" className="block text-sm font-medium">新密码</label>
      <input id="password" name="password" type="password" required minLength={10}
        autoComplete="new-password" className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
      <label htmlFor="passwordConfirmation" className="block text-sm font-medium">确认密码</label>
      <input id="passwordConfirmation" name="passwordConfirmation" type="password" required minLength={10}
        autoComplete="new-password" className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
      <button className="w-full rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground">
        保存密码并进入 Paperly
      </button>
    </form>
    {query.error === "mismatch" && <p role="alert" className="mt-4 text-sm text-destructive">两次输入的密码不一致。</p>}
    {query.error === "weak" && <p role="alert" className="mt-4 text-sm text-destructive">密码需要至少 10 位，并包含字母和数字。</p>}
    {query.error === "update" && <p role="alert" className="mt-4 text-sm text-destructive">
      {query.reason === "same_password" ? "新密码不能与当前密码相同。" : "密码暂时无法更新，请稍后重试。"}
    </p>}
    {query.error === "save" && <p role="alert" className="mt-4 text-sm text-destructive">密码已更新，但账号状态保存失败，请重试。</p>}
    <form action={signOutAction} className="mt-6">
      <button className="text-sm text-muted-foreground underline">退出并返回登录</button>
    </form>
  </main>;
}
