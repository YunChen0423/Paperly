-- User-configurable recurring paper discovery jobs.
create table if not exists public.paper_discovery_tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) default auth.uid(),
  name text not null,
  search_prompt text not null,
  classification_criteria text not null,
  project_id uuid not null,
  cadence_days integer not null check (cadence_days in (3, 7)),
  paper_limit integer not null check (paper_limit between 1 and 20),
  enabled boolean not null default true,
  last_status text not null default 'idle' check (last_status in ('idle', 'running', 'success', 'failed')),
  last_error text,
  last_run_at timestamptz,
  next_run_at timestamptz not null default now(),
  last_considered_count integer not null default 0,
  last_added_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint discovery_project_owner_fk
    foreign key (project_id, owner_id) references public.projects (id, owner_id) on delete cascade
);

create index if not exists paper_discovery_tasks_due_idx
  on public.paper_discovery_tasks (enabled, next_run_at);
create index if not exists paper_discovery_tasks_owner_idx
  on public.paper_discovery_tasks (owner_id);

drop trigger if exists paper_discovery_tasks_set_updated_at on public.paper_discovery_tasks;
create trigger paper_discovery_tasks_set_updated_at
  before update on public.paper_discovery_tasks
  for each row execute function public.set_updated_at();

alter table public.paper_discovery_tasks enable row level security;
revoke all on public.paper_discovery_tasks from anon, authenticated;
grant select, insert, update, delete on public.paper_discovery_tasks to authenticated;

drop policy if exists "paper_discovery_tasks_owner_select" on public.paper_discovery_tasks;
create policy "paper_discovery_tasks_owner_select"
  on public.paper_discovery_tasks for select to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_paperly_member()));
drop policy if exists "paper_discovery_tasks_owner_insert" on public.paper_discovery_tasks;
create policy "paper_discovery_tasks_owner_insert"
  on public.paper_discovery_tasks for insert to authenticated
  with check (owner_id = (select auth.uid()) and (select private.is_paperly_member()));
drop policy if exists "paper_discovery_tasks_owner_update" on public.paper_discovery_tasks;
create policy "paper_discovery_tasks_owner_update"
  on public.paper_discovery_tasks for update to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_paperly_member()))
  with check (owner_id = (select auth.uid()) and (select private.is_paperly_member()));
drop policy if exists "paper_discovery_tasks_owner_delete" on public.paper_discovery_tasks;
create policy "paper_discovery_tasks_owner_delete"
  on public.paper_discovery_tasks for delete to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_paperly_member()));

-- Background jobs have no user JWT, but AI usage must still be charged to the
-- task owner. Only the service role can invoke this function.
create or replace function public.consume_ai_quota_for_user(target_user uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare counted integer;
begin
  if target_user is null or not exists (
    select 1 from public.app_members
    where user_id = target_user and active and password_set_at is not null
  ) then
    raise exception 'Not authorized';
  end if;

  insert into public.ai_global_usage (usage_day, call_count)
  values ((now() at time zone 'utc')::date, 1)
  on conflict (usage_day) do update
    set call_count = public.ai_global_usage.call_count + 1
    where public.ai_global_usage.call_count < 500
  returning call_count into counted;
  if counted is null then raise exception 'Daily global AI limit reached'; end if;

  counted := null;
  insert into public.ai_daily_usage (user_id, usage_day, call_count)
  values (target_user, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, usage_day) do update
    set call_count = public.ai_daily_usage.call_count + 1
    where public.ai_daily_usage.call_count < 50
  returning call_count into counted;
  if counted is null then raise exception 'Daily user AI limit reached'; end if;
  return true;
end;
$$;
revoke all on function public.consume_ai_quota_for_user(uuid) from public, anon, authenticated;
grant execute on function public.consume_ai_quota_for_user(uuid) to service_role;

-- Refresh PostgREST immediately after the new table and permissions exist.
notify pgrst, 'reload schema';
