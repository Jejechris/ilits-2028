create schema private;
revoke all on schema private from public;
grant usage on schema private to supabase_auth_admin, authenticated;

create type public.workspace_role as enum ('ADMIN', 'MEMBER');
create type public.organization_position as enum ('KADIV', 'WAKADIV', 'STAFF_AHLI', 'STAFF');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid references public.workspaces(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  role public.workspace_role not null,
  position public.organization_position not null,
  primary key (workspace_id, user_id),
  check (
    (role = 'ADMIN' and position in ('KADIV', 'WAKADIV'))
    or (role = 'MEMBER' and position in ('STAFF_AHLI', 'STAFF'))
  )
);

create index workspace_members_user_id_idx on public.workspace_members (user_id);
alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;

revoke all on public.profiles, public.workspaces, public.workspace_members from public, anon, authenticated;
grant select on public.profiles, public.workspaces, public.workspace_members to authenticated;

create function private.is_its_email(email text)
returns boolean
language sql
immutable
strict
set search_path = ''
as $$
  select email ~* '^[^@[:space:]]+@student[.]its[.]ac[.]id$';
$$;

create function private.restrict_signup_email(event jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case
    when private.is_its_email(event->'user'->>'email') then '{}'::jsonb
    else jsonb_build_object('error', jsonb_build_object(
      'http_code', 403,
      'message', 'Gunakan email @student.its.ac.id.'
    ))
  end;
$$;

create function private.has_verified_its_email()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users
    where id = (select auth.uid())
      and email_confirmed_at is not null
      and private.is_its_email(email)
  );
$$;

create function private.create_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;

revoke all on function private.is_its_email(text), private.restrict_signup_email(jsonb),
  private.has_verified_its_email(), private.create_profile() from public, anon, authenticated;
grant execute on function private.is_its_email(text), private.restrict_signup_email(jsonb) to supabase_auth_admin;
grant execute on function private.has_verified_its_email() to authenticated;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function private.create_profile();

create policy profiles_read_self on public.profiles
for select to authenticated
using (id = (select auth.uid()) and (select private.has_verified_its_email()));

create policy memberships_read_self on public.workspace_members
for select to authenticated
using (user_id = (select auth.uid()) and (select private.has_verified_its_email()));

create policy workspaces_read_member on public.workspaces
for select to authenticated
using (exists (
  select 1 from public.workspace_members membership
  where membership.workspace_id = workspaces.id
    and membership.user_id = (select auth.uid())
));
