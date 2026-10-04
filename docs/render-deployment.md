# Render deployment

Paperly runs as a Docker web service because PDF processing needs Node.js,
Python, Poppler, fonts, and the PDFMathTranslate runtime.

## Service settings

- Language: `Docker`
- Branch while testing: `codex/private-accounts-r2`
- Root directory: leave empty
- Compute: `Free` is acceptable for login and light testing
- Health check path: `/api/health`
- Auto-deploy: `On Commit`

Render uses the `CMD` from `Dockerfile`; Docker services do not need build or
start commands in the dashboard.

If the service uses Render's native Node runtime instead, Paperly's `prebuild`
hook creates the same `.venv-pdf2zh` environment during deployment. Docker is
still preferred because it also pins the required OS packages and fonts.

## Required environment variables

Set these in the Render dashboard. Never commit their values.

```text
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
PAPERLY_AUTH_ENABLED=true
NEXT_PUBLIC_SITE_URL=https://<service-name>.onrender.com

R2_ACCOUNT_ID
R2_ACCESS_KEY_ID
R2_SECRET_ACCESS_KEY
R2_BUCKET

PDF_TRANSLATION_MODE=hunyuan
PDF_TRANSLATION_WORKER_URL=https://your-cloud-run-worker.run.app
PDF_TRANSLATION_WORKER_SECRET=replace-with-a-long-random-secret
HUNYUAN_API_KEY
HUNYUAN_BASE_URL=https://tokenhub.tencentmaas.com/v1
HUNYUAN_MODEL=hy-mt2-pro

OPENAI_API_KEY
OPENAI_BASE_URL=https://api.deepseek.com
OPENAI_MODEL=deepseek-v4-flash
```

When `PDF_TRANSLATION_WORKER_URL` is configured, high-memory PDF processing runs
on Cloud Run instead of the Render web instance. See
[`docs/cloud-run-pdf-worker.md`](./cloud-run-pdf-worker.md). The Hunyuan API key
can then be removed from Render and kept only on Cloud Run.

The three `NEXT_PUBLIC_*` values are intentionally made available during the
Docker build. They are browser-visible configuration, not secrets. All service
role, R2, Hunyuan, and OpenAI credentials remain runtime-only.

Do not configure Ollama on a Render Free instance. Its model and memory needs
exceed the free service's practical limits; use the Hunyuan translation mode.

## Supabase Auth

After Render assigns the service URL, set the same origin in Supabase Auth:

- Site URL: `https://<service-name>.onrender.com`
- Redirect allow list: `https://<service-name>.onrender.com/auth/callback`

Changing to a custom domain later requires updating `NEXT_PUBLIC_SITE_URL`, the
Supabase Site URL, and the redirect allow list, followed by a new deployment.

Paperly's first-time and password-reset flow uses a numeric email OTP instead
of a clickable email link. In Authentication > Email Templates, edit the Magic
Link template so the message displays `{{ .Token }}`. Keep the template free of
`{{ .ConfirmationURL }}` if users should only enter a code in Paperly.

The built-in Supabase mailer is only suitable for initial testing and has a very
low project-wide send limit. Configure Authentication > Emails > SMTP Settings
before inviting users. For small-scale testing before buying a domain, a
dedicated QQ Mail account can provide SMTP after its SMTP authorization code is
enabled:

- Host: `smtp.qq.com`
- Port: `465`
- Username: the complete QQ email address
- Password: the QQ Mail SMTP authorization code (not the account password)
- Sender email: the same QQ email address
- Sender name: `Paperly`

Do not commit the SMTP key or paste it into Render; Supabase owns this setting.
