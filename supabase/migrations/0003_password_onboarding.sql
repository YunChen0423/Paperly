-- Existing members remain usable while the application deploys. After the new
-- version is live, reset their password_set_at values to null so they complete
-- the same password onboarding flow as newly invited members.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'app_members'
      and column_name = 'password_set_at'
  ) then
    alter table public.app_members add column password_set_at timestamptz;
    update public.app_members set password_set_at = now();
  end if;
end $$;

create or replace function private.is_paperly_member()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.app_members
    where user_id = (select auth.uid())
      and active
      and password_set_at is not null
  );
$$;
revoke all on function private.is_paperly_member() from public, anon;
grant execute on function private.is_paperly_member() to authenticated;
