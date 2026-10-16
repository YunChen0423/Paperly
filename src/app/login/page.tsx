import { signInWithPassword } from "./actions";
import { LoginFields } from "./login-fields";
import { PasswordSetupFlow } from "./password-setup-flow";

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<{ error?: string }>;
}) {
  const query = await searchParams;
  return <div className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-6">
    <h1 className="text-3xl font-semibold tracking-tight">Paperly</h1>
    <p className="mt-2 text-sm text-muted-foreground">使用受邀邮箱和密码登录。</p>
    <form action={signInWithPassword} className="mt-8 space-y-3">
      <LoginFields initialError={query.error} />
    </form>
    <details className="mt-6 rounded-md border px-4 py-3">
      <summary className="cursor-pointer text-sm font-medium">首次设置或重置密码</summary>
      <PasswordSetupFlow />
    </details>
  </div>;
}
