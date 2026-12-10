# Render deployment

Paperly runs as a Docker web service because PDF processing needs Node.js,
Python, Poppler, fonts, and the PDFMathTranslate runtime.

## Service settings

- Language: `Docker`
- Branch: `main`
- Root directory: leave empty
- Compute: small instances are for login and light testing; PDF workloads must be load-tested against the actual RAM limit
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
NEXT_PUBLIC_SITE_URL=https://paperly-7ck5.onrender.com
COMPANION_SESSION_SECRET=<long-random-secret>

R2_ACCOUNT_ID
R2_ACCESS_KEY_ID
R2_SECRET_ACCESS_KEY
R2_BUCKET

PDF_TRANSLATION_WORKER_URL=https://your-cloud-run-worker.run.app
PDF_TRANSLATION_WORKER_SECRET=replace-with-a-long-random-secret
HUNYUAN_API_KEY
HUNYUAN_BASE_URL=https://tokenhub.tencentmaas.com/v1
HUNYUAN_MODEL=hy-mt2-pro

OPENAI_API_KEY
OPENAI_BASE_URL=https://api.deepseek.com
OPENAI_MODEL=deepseek-v4-flash

OPENALEX_API_KEY=<optional-for-light-use>
CRON_SECRET=<long-random-secret>
```

When `PDF_TRANSLATION_WORKER_URL` is configured, high-memory PDF translation runs
on Cloud Run instead of the Render web instance. See
[`docs/cloud-run-pdf-worker.md`](./cloud-run-pdf-worker.md). The Hunyuan API key
can then be removed from Render and kept only on Cloud Run.

The three `NEXT_PUBLIC_*` values are intentionally made available during the
Docker build. They are browser-visible configuration, not secrets. All service
role, R2, Hunyuan, and OpenAI credentials remain runtime-only.

Do not configure Ollama on a Render Free instance. Its model and memory needs
exceed the free service's practical limits; use the Hunyuan translation mode.

## Memory exhaustion checks

If Render reports a memory-limit restart, compare the Memory graph and runtime
logs at that exact time. A healthy `/api/health` after restart does not prove
the peak has been fixed. `[Paperly PDF] start/end` logs include RSS, V8 heap,
external and ArrayBuffer memory for each heavy task. Linux cgroup v2 also logs
`containerMB` and `limitMB`, including child processes. Process RSS excludes
child processes; Render metrics include the whole instance.

PDF text extraction, full-text indexing and uncached thumbnails share one
process-wide gate. Busy thumbnails return 429 with Retry-After and retry in the
browser. Import admission is checked before reading the multipart body; a second
import receives 429 instead of allocating another large PDF. AI recognition has
bounded attempts/timeouts; imports show progress without blocking the page.

On Render, configure `PDF_TRANSLATION_WORKER_URL` and
`PDF_TRANSLATION_WORKER_SECRET`. Missing worker configuration no longer falls
back silently to a local Python/ML process. `PAPERLY_ALLOW_IN_PROCESS_TRANSLATION=true`
is an explicit opt-in only for instances with sufficient tested RAM. Original
PDF reading still works without translation.

For continuing OOMs after these fixes, use a plan with **more RAM**, not merely
a paid plan with the same memory cap. A 2 GB web instance is a reasonable next
test target, not a guarantee for every PDF. Keep translation on its external
worker and compare measured peak RAM before choosing a larger plan.

## Database migrations

Before enabling paper discovery, run the following file in the Supabase SQL
Editor:

```text
supabase/migrations/0004_paper_discovery_tasks.sql
```

Until the migration is applied, Paperly shows an initialization notice instead
of crashing the settings page. The migration is not run automatically by a
Render Git deployment.

## Scheduled paper discovery

`vercel.json` schedules are not used by Render. Create a Render Cron Job (or an
equivalent external scheduler) that runs once per day and calls:

```bash
curl -fsS -H "Authorization: Bearer $CRON_SECRET" \
  https://paperly-7ck5.onrender.com/api/discovery/run
```

Use the same `CRON_SECRET` value on the web service and the scheduler. The API
checks due dates itself, so a daily trigger supports both three-day and weekly
tasks without running them early.

## Desktop reader

Before deploying the shared desktop connection check, run
`supabase/migrations/0005_companion_presence.sql` in the Supabase SQL editor.
The presence table is service-role-only; browser and desktop requests must
authenticate through the API. Missing schema returns HTTP 503 (unknown state),
never a claim that the app is uninstalled.

Desktop session links and redirects use Render's `RENDER_EXTERNAL_URL` (supplied
by Render), falling back to `NEXT_PUBLIC_SITE_URL`. In production this must be
the public HTTPS origin, never localhost or Render's internal listening address.
The browser shows only a spinner on the launcher for at most three seconds
from the click, including suggestions and session requests. A timeout displays
a non-modal hint and keeps a previously confirmed installation. Late heartbeats
clear the hint. Installation instructions open only when requested or needed.
The native app opens expanded on launch (including a welcome on first install).
The single website entry is a permanent Desktop Reader item above Settings in
the sidebar (a book icon when collapsed). It never disappears based on presence,
so users can relaunch immediately after quitting, including after a crash or
network failure. There is no second website bubble in the bottom-right corner.
On normal quit the app stops/drains heartbeats and waits for an offline
acknowledgement, bounded to two seconds. Presence remains a connection hint with
a 12-second lease fallback; it does not gate the entry. Desktop version 0.1.1 is
required for expanded launch and the reliable quit flow. Logs in
`/tmp/paperly-companion.log` include the actual app version, expanded-launch
decisions, and quit acknowledgement duration/result, without session tickets.

The beta download is committed at
`public/downloads/Paperly-Companion-macOS.zip`, so Docker deployments serve it
at `/downloads/Paperly-Companion-macOS.zip`. Rebuild it on macOS after native
changes with `npm run companion:package`.

The current beta uses the `paperly://` custom scheme and an ad-hoc signature.
After Apple Developer enrollment, configure these additional variables:

```text
APPLE_TEAM_ID=<team-id>
PAPERLY_COMPANION_BUNDLE_ID=app.paperly.companion
```

Then enable the example Associated Domains entitlement, sign with Developer
ID, notarize the archive, and verify:

```text
https://paperly-7ck5.onrender.com/.well-known/apple-app-site-association
```

Without `APPLE_TEAM_ID`, that endpoint intentionally returns HTTP 503 and the
website continues to use the beta custom-scheme flow.

## Supabase Auth

After Render assigns the service URL, set the same origin in Supabase Auth:

- Site URL: `https://paperly-7ck5.onrender.com`
- Redirect allow list: `https://paperly-7ck5.onrender.com/auth/callback`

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

Do not commit the SMTP authorization code. Supabase owns the Auth mail setting.
For invitation application notifications, the Paperly server also needs the SMTP
credentials in Render environment variables; see `docs/invitation-requests.md`.
