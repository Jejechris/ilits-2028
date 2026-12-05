create type public.workspace_kind as enum ('ORGANISASI', 'PERSONAL');

alter table public.workspaces
  add column kind public.workspace_kind not null default 'ORGANISASI',
  add constraint workspaces_id_kind_key unique (id, kind);

create table public.event_sub_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  workspace_kind public.workspace_kind not null default 'ORGANISASI' check (workspace_kind = 'ORGANISASI'),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  created_at timestamptz not null default statement_timestamp(),
  unique (workspace_id, id),
  foreign key (workspace_id, workspace_kind) references public.workspaces (id, kind) on delete cascade
);

create unique index event_sub_events_name_idx on public.event_sub_events (workspace_id, lower(name));
alter table public.event_sub_events enable row level security;
revoke all on public.event_sub_events from public, anon, authenticated;
grant select on public.event_sub_events to authenticated;

alter table public.workspace_members
  drop constraint workspace_members_workspace_id_fkey,
  drop constraint workspace_members_check,
  add column workspace_kind public.workspace_kind not null default 'ORGANISASI',
  add column sub_event_id uuid,
  add constraint workspace_members_workspace_id_fkey foreign key (workspace_id, workspace_kind)
    references public.workspaces (id, kind) on delete cascade,
  add constraint workspace_members_sub_event_fk foreign key (workspace_id, sub_event_id)
    references public.event_sub_events (workspace_id, id),
  add constraint workspace_members_position_check check (
    (workspace_kind = 'PERSONAL' and role = 'ADMIN' and position = 'OWNER')
    or (workspace_kind = 'ORGANISASI' and (
      (role = 'ADMIN' and position in ('KADIV', 'WAKADIV'))
      or (role = 'MEMBER' and position in ('STAFF_AHLI', 'STAFF'))
    ))
  ),
  -- Staff lama boleh belum mendapat sub-event, sehingga tidak melihat sub-event mana pun.
  add constraint workspace_members_assignment_check check (sub_event_id is null or position = 'STAFF');

create unique index workspace_personal_one_owner on public.workspace_members (workspace_id) where workspace_kind = 'PERSONAL';
create unique index workspace_personal_one_per_user on public.workspace_members (user_id) where workspace_kind = 'PERSONAL';

create policy event_sub_events_read_assigned on public.event_sub_events
for select to authenticated
using (exists (
  select 1 from public.workspace_members membership
  where membership.workspace_id = event_sub_events.workspace_id and membership.user_id = (select auth.uid())
    and (membership.position in ('KADIV', 'WAKADIV', 'STAFF_AHLI') or membership.sub_event_id = event_sub_events.id)
));

create table private.workspace_audit (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id),
  actor_id uuid,
  subject_id uuid not null,
  action text not null,
  changes jsonb not null default '{}'::jsonb,
  at timestamptz not null default statement_timestamp()
);
alter table private.workspace_audit enable row level security;

create function private.verified_account(p_email text)
returns uuid
language plpgsql stable
set search_path = ''
as $$
declare
  account_id uuid;
begin
  select account.id into strict account_id from auth.users account
  join public.profiles profile on profile.id = account.id
  where lower(account.email) = lower(btrim(p_email))
    and account.email_confirmed_at is not null and private.is_its_email(account.email);
  return account_id;
exception
  when no_data_found or too_many_rows then
    raise exception 'Akun ITS terverifikasi tidak ditemukan.';
end;
$$;

create function private.bootstrap_organization(p_name text, p_email text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  lead uuid := private.verified_account(p_email);
  workspace uuid;
begin
  insert into public.workspaces (name, kind) values (btrim(p_name), 'ORGANISASI') returning id into workspace;
  insert into public.workspace_members (workspace_id, user_id, role, position) values (workspace, lead, 'ADMIN', 'KADIV');
  insert into private.workspace_audit (workspace_id, subject_id, action)
  values (workspace, lead, 'ORGANIZATION_CREATE');
  return workspace;
end;
$$;

create function private.require_org_admin(p_workspace uuid)
returns void
language plpgsql stable
set search_path = ''
as $$
begin
  if not private.has_verified_its_email() or not exists (
    select 1 from public.workspace_members
    where workspace_id = p_workspace and user_id = auth.uid() and workspace_kind = 'ORGANISASI' and role = 'ADMIN'
  ) then
    raise exception 'Hanya admin workspace organisasi yang dapat melakukan aksi ini.' using errcode = '42501';
  end if;
end;
$$;

create function public.workspace_personal_create(p_name text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  workspace uuid;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 2029));
  select workspace_id into workspace from public.workspace_members where user_id = actor and workspace_kind = 'PERSONAL';
  if found then return workspace; end if;
  insert into public.workspaces (name, kind) values (btrim(p_name), 'PERSONAL') returning id into workspace;
  insert into public.workspace_members (workspace_id, user_id, role, position, workspace_kind)
  values (workspace, actor, 'ADMIN', 'OWNER', 'PERSONAL');
  insert into private.workspace_audit (workspace_id, actor_id, subject_id, action)
  values (workspace, actor, actor, 'PERSONAL_CREATE');
  return workspace;
end;
$$;

create function public.workspace_roster(p_workspace uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform private.require_org_admin(p_workspace);
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', membership.user_id, 'email', account.email, 'role', membership.role,
      'position', membership.position, 'sub_event_id', membership.sub_event_id,
      'verified', account.email_confirmed_at is not null and coalesce(private.is_its_email(account.email), false)
    ) order by membership.role, account.email), '[]')
    from public.workspace_members membership
    join auth.users account on account.id = membership.user_id
    where membership.workspace_id = p_workspace
  );
end;
$$;

create function public.workspace_sub_event_create(p_workspace uuid, p_name text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  event_id uuid;
begin
  perform private.require_org_admin(p_workspace);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text, 2028));
  perform private.require_org_admin(p_workspace);
  insert into public.event_sub_events (workspace_id, name)
  values (p_workspace, btrim(p_name)) returning id into event_id;
  insert into private.workspace_audit (workspace_id, actor_id, subject_id, action)
  values (p_workspace, auth.uid(), event_id, 'SUB_EVENT_CREATE');
  return event_id;
end;
$$;

create function public.workspace_member_write(
  p_workspace uuid, p_member uuid, p_email text, p_position public.organization_position, p_sub_event uuid, p_remove boolean
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  current_member public.workspace_members;
  subject uuid;
  next_role public.workspace_role;
begin
  perform private.require_org_admin(p_workspace);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text, 2028));
  perform private.require_org_admin(p_workspace);

  if p_remove is null or (p_member is null and p_remove) or (p_member is null and nullif(btrim(p_email), '') is null) then
    raise exception 'Pilih anggota atau masukkan email ITS.';
  end if;

  if p_member is null then
    subject := private.verified_account(p_email);
  else
    subject := p_member;
  end if;
  select * into current_member from public.workspace_members
  where workspace_id = p_workspace and user_id = subject;
  if p_member is not null and not found then raise exception 'Anggota tidak ditemukan di workspace ini.'; end if;
  if p_member is null and current_member.user_id is not null then raise exception 'Akun sudah menjadi anggota workspace.'; end if;

  if not p_remove then
    if p_position is null or p_position = 'OWNER' then raise exception 'Pilih jabatan organisasi.'; end if;
    if (p_position = 'STAFF') <> (p_sub_event is not null) then
      raise exception 'Staff harus ditugaskan ke satu sub-event. Jabatan lain memiliki akses semua sub-event.';
    end if;
    if p_sub_event is not null and not exists (
      select 1 from public.event_sub_events where workspace_id = p_workspace and id = p_sub_event
    ) then raise exception 'Sub-event tidak tersedia di workspace ini.'; end if;
    next_role := case when p_position in ('KADIV', 'WAKADIV') then 'ADMIN' else 'MEMBER' end;
  end if;

  if current_member.role = 'ADMIN' and (p_remove or next_role = 'MEMBER') and not exists (
    select 1 from public.workspace_members membership
    join auth.users account on account.id = membership.user_id
    where membership.workspace_id = p_workspace and membership.role = 'ADMIN' and membership.user_id <> subject
      and account.email_confirmed_at is not null and private.is_its_email(account.email)
  ) then raise exception 'Admin terakhir tidak dapat dicabut atau diturunkan jabatannya.'; end if;

  if p_remove then
    delete from public.workspace_members where workspace_id = p_workspace and user_id = subject;
  elsif p_member is null then
    insert into public.workspace_members (workspace_id, user_id, role, position, sub_event_id)
    values (p_workspace, subject, next_role, p_position, p_sub_event);
  else
    update public.workspace_members
    set role = next_role, position = p_position, sub_event_id = p_sub_event
    where workspace_id = p_workspace and user_id = subject;
  end if;

  insert into private.workspace_audit (workspace_id, actor_id, subject_id, action, changes)
  values (p_workspace, auth.uid(), subject,
    case when p_remove then 'MEMBER_REMOVE' when p_member is null then 'MEMBER_ADD' else 'MEMBER_UPDATE' end,
    jsonb_build_object('from', current_member.position, 'to', p_position,
      'old_sub_event', current_member.sub_event_id, 'new_sub_event', p_sub_event)
  );
  return subject;
end;
$$;

revoke execute on function private.verified_account(text), private.bootstrap_organization(text, text),
  private.require_org_admin(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.workspace_personal_create(text), public.workspace_roster(uuid),
  public.workspace_sub_event_create(uuid, text), public.workspace_member_write(uuid, uuid, text, public.organization_position, uuid, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.workspace_personal_create(text), public.workspace_roster(uuid),
  public.workspace_sub_event_create(uuid, text), public.workspace_member_write(uuid, uuid, text, public.organization_position, uuid, boolean)
  to authenticated;
