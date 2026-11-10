-- Shared, short-lived UI presence, accessible only through authenticated routes.
create table if not exists public.companion_presence (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_seen_at timestamptz not null default now()
);
alter table public.companion_presence enable row level security;
revoke all on public.companion_presence from public, anon, authenticated;
grant select, insert, update, delete on public.companion_presence to service_role;
