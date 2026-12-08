-- Public forms may only access this table through the server's service role.
create table public.invitation_requests (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null,
  affiliation text not null,
  reason text not null,
  created_at timestamptz not null default now(),
  notified_at timestamptz
);
alter table public.invitation_requests enable row level security;
revoke all on public.invitation_requests from anon, authenticated;
grant all on public.invitation_requests to service_role;

-- Serialize reservations across instances to enforce email and global mail limits.
create function public.reserve_invitation_request(p_email text, p_name text, p_affiliation text, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare request_id uuid;
begin
  perform pg_advisory_xact_lock(630006);
  if exists (select 1 from public.invitation_requests where email = p_email
    and created_at > now() - case when notified_at is null then interval '5 minutes' else interval '24 hours' end)
    or (select count(*) from public.invitation_requests where created_at > now() - interval '1 hour') >= 30 then
    return null;
  end if;
  insert into public.invitation_requests (email, name, affiliation, reason)
  values (p_email, p_name, p_affiliation, p_reason)
  on conflict (email) do update set id = gen_random_uuid(), name = excluded.name,
    affiliation = excluded.affiliation, reason = excluded.reason, created_at = now(), notified_at = null
  returning id into request_id;
  return request_id;
end;
$$;
revoke all on function public.reserve_invitation_request(text, text, text, text) from public, anon, authenticated;
grant execute on function public.reserve_invitation_request(text, text, text, text) to service_role;
