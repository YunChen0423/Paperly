-- Apply before enabling PAPERLY_AUTH_ENABLED. Legacy rows remain unassigned until
-- scripts/claim-legacy-data.mjs is run for the owner's confirmed Auth account.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
create table if not exists public.app_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.app_members enable row level security;
revoke all on public.app_members from anon, authenticated;
grant select on public.app_members to authenticated;
drop policy if exists "members can read their own membership" on public.app_members;
create policy "members can read their own membership"
  on public.app_members for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function private.is_paperly_member()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.app_members
    where user_id = (select auth.uid()) and active
  );
$$;
revoke all on function private.is_paperly_member() from public, anon;
grant execute on function private.is_paperly_member() to authenticated;

do $$
declare table_name text;
begin
  foreach table_name in array array[
    'papers', 'projects', 'field_definitions', 'highlights',
    'knowledge_cards', 'paper_projects', 'knowledge_card_projects'
  ] loop
    execute format('alter table public.%I add column if not exists owner_id uuid references auth.users(id) default auth.uid()', table_name);
    execute format('create index if not exists %I on public.%I (owner_id)', table_name || '_owner_id_idx', table_name);
    execute format('revoke all on public.%I from anon, authenticated', table_name);
    execute format('grant select, insert, update, delete on public.%I to authenticated', table_name);
    execute format('drop policy if exists %I on public.%I', table_name || '_owner_select', table_name);
    execute format('drop policy if exists %I on public.%I', table_name || '_owner_insert', table_name);
    execute format('drop policy if exists %I on public.%I', table_name || '_owner_update', table_name);
    execute format('drop policy if exists %I on public.%I', table_name || '_owner_delete', table_name);
    execute format('create policy %I on public.%I for select to authenticated using (owner_id = (select auth.uid()) and (select private.is_paperly_member()))', table_name || '_owner_select', table_name);
    execute format('create policy %I on public.%I for insert to authenticated with check (owner_id = (select auth.uid()) and (select private.is_paperly_member()))', table_name || '_owner_insert', table_name);
    execute format('create policy %I on public.%I for update to authenticated using (owner_id = (select auth.uid()) and (select private.is_paperly_member())) with check (owner_id = (select auth.uid()) and (select private.is_paperly_member()))', table_name || '_owner_update', table_name);
    execute format('create policy %I on public.%I for delete to authenticated using (owner_id = (select auth.uid()) and (select private.is_paperly_member()))', table_name || '_owner_delete', table_name);
  end loop;
end $$;

-- Composite foreign keys stop users from linking their own records to another
-- user's papers, projects, highlights, or cards even when an ID is guessed.
alter table public.highlights drop constraint if exists highlights_paper_owner_fk;
alter table public.knowledge_cards drop constraint if exists cards_paper_owner_fk;
alter table public.knowledge_cards drop constraint if exists cards_highlight_owner_fk;
alter table public.paper_projects drop constraint if exists paper_projects_paper_owner_fk;
alter table public.paper_projects drop constraint if exists paper_projects_project_owner_fk;
alter table public.knowledge_card_projects drop constraint if exists card_projects_card_owner_fk;
alter table public.knowledge_card_projects drop constraint if exists card_projects_project_owner_fk;
alter table public.papers drop constraint if exists papers_id_owner_unique;
alter table public.projects drop constraint if exists projects_id_owner_unique;
alter table public.highlights drop constraint if exists highlights_id_owner_unique;
alter table public.knowledge_cards drop constraint if exists knowledge_cards_id_owner_unique;
alter table public.papers add constraint papers_id_owner_unique unique (id, owner_id);
alter table public.projects add constraint projects_id_owner_unique unique (id, owner_id);
alter table public.highlights add constraint highlights_id_owner_unique unique (id, owner_id);
alter table public.knowledge_cards add constraint knowledge_cards_id_owner_unique unique (id, owner_id);
alter table public.highlights add constraint highlights_paper_owner_fk
  foreign key (paper_id, owner_id) references public.papers (id, owner_id) on delete cascade;
alter table public.knowledge_cards add constraint cards_paper_owner_fk
  foreign key (paper_id, owner_id) references public.papers (id, owner_id) on delete set null (paper_id);
alter table public.knowledge_cards add constraint cards_highlight_owner_fk
  foreign key (highlight_id, owner_id) references public.highlights (id, owner_id) on delete set null (highlight_id);
alter table public.paper_projects add constraint paper_projects_paper_owner_fk
  foreign key (paper_id, owner_id) references public.papers (id, owner_id) on delete cascade;
alter table public.paper_projects add constraint paper_projects_project_owner_fk
  foreign key (project_id, owner_id) references public.projects (id, owner_id) on delete cascade;
alter table public.knowledge_card_projects add constraint card_projects_card_owner_fk
  foreign key (knowledge_card_id, owner_id) references public.knowledge_cards (id, owner_id) on delete cascade;
alter table public.knowledge_card_projects add constraint card_projects_project_owner_fk
  foreign key (project_id, owner_id) references public.projects (id, owner_id) on delete cascade;

-- A database-backed counter works across multiple application processes.
create table if not exists public.ai_daily_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  usage_day date not null,
  call_count integer not null default 0,
  primary key (user_id, usage_day)
);
create table if not exists public.ai_global_usage (
  usage_day date primary key,
  call_count integer not null default 0
);
alter table public.ai_daily_usage enable row level security;
alter table public.ai_global_usage enable row level security;
revoke all on public.ai_daily_usage, public.ai_global_usage from anon, authenticated;
grant select on public.ai_daily_usage to authenticated;
drop policy if exists "members can see their own AI usage" on public.ai_daily_usage;
create policy "members can see their own AI usage"
  on public.ai_daily_usage for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.consume_ai_quota()
returns boolean language plpgsql security definer set search_path = '' as $$
declare counted integer;
begin
  if (select auth.uid()) is null or not (select private.is_paperly_member()) then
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
  values ((select auth.uid()), (now() at time zone 'utc')::date, 1)
  on conflict (user_id, usage_day) do update
    set call_count = public.ai_daily_usage.call_count + 1
    where public.ai_daily_usage.call_count < 50
  returning call_count into counted;
  if counted is null then raise exception 'Daily user AI limit reached'; end if;
  return true;
end;
$$;
revoke all on function public.consume_ai_quota() from public, anon;
grant execute on function public.consume_ai_quota() to authenticated;
