-- ============================================================================
-- Migrasi 22: Profil Nama Lengkap + Status Password & Hierarki Workspace
--             (PO Eksekutif -> Divisi -> Sub-Divisi) dengan Cascading RBAC
--
-- 1. Profil panitia (`public.profiles`):
--    - `full_name` (nama lengkap panitia, misal "Jesen Christofer Sonbai"),
--      sementara username otomatis menggunakan NRP / prefix email ITS
--      sebelum `@student.its.ac.id`.
--    - `password_set_at` untuk menandai panitia sudah mengatur password setelah
--      verifikasi email pertama kali.
--    - `private.workspace_invites.full_name` opsional untuk pra-isi nama dari CSV.
-- 2. Hierarki Workspace Organisasi (`public.workspaces`):
--    - `unit_type`: `EXECUTIVE` (khusus PO/BPH) -> `DIVISION` -> `SUB_DIVISION`
--      (`NULL` untuk workspace `PERSONAL`).
--    - `parent_workspace_id` dengan B-tree index penuh (`unindexed_fk_count = 0`).
--    - Workspace organisasi yang sudah ada otomatis menjadi `EXECUTIVE`.
-- 3. Cascading Membership (`private.effective_membership`):
--    - PO & BPH di `EXECUTIVE` otomatis memiliki akses pengawasan/kelola pada
--      seluruh `DIVISION` & `SUB_DIVISION` di bawahnya (tetap patuh hierarki
--      `can_manage_position` sehingga BPH tidak bisa menyentuh PO/BPH).
--    - KADIV & WAKADIV di `DIVISION` otomatis memiliki akses kelola pada seluruh
--      `SUB_DIVISION` di bawah divisinya saja (terisolasi dari divisi lain & PO).
--    - KASUBDIV, WAKASUBDIV, STAFF_AHLI, STAFF hanya melihat unit tempat mereka
--      terdaftar; STAFF_AHLI & STAFF tetap diblokir total dari modul Keuangan.
-- 4. Optimasi Performa Single-Round-Trip:
--    - `public.workspace_list_accessible()` & `public.workspace_context(uuid)`
--      memuat pohon workspace, profil, KPI, anak unit, dan switcher dalam 1 RPC.
-- ============================================================================

-- 1. Profil nama lengkap & status password
alter table public.profiles
  add column if not exists full_name text
    check (full_name is null or char_length(btrim(full_name)) between 1 and 120),
  add column if not exists password_set_at timestamptz;

alter table private.workspace_invites
  add column if not exists full_name text
    check (full_name is null or char_length(btrim(full_name)) between 1 and 120);

create or replace function private.display_label(p_full_name text, p_email text)
returns text
language sql immutable
set search_path = ''
as $$
  select coalesce(
    nullif(btrim(coalesce(p_full_name, '')), ''),
    split_part(coalesce(p_email, ''), '@', 1)
  );
$$;

create or replace function private.create_profile()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  meta_name text := nullif(btrim(coalesce(
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'name',
    ''
  )), '');
begin
  if meta_name is not null and char_length(meta_name) > 120 then
    meta_name := left(meta_name, 120);
  end if;
  insert into public.profiles (id, full_name)
  values (new.id, meta_name)
  on conflict (id) do update
    set full_name = coalesce(public.profiles.full_name, excluded.full_name);
  return new;
end;
$$;

create or replace function public.profile_self()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  rec record;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  select
    u.id,
    u.email,
    split_part(lower(u.email), '@', 1) as username,
    p.full_name,
    (p.password_set_at is not null) as password_configured
  into rec
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = actor_id;

  return jsonb_build_object(
    'id', rec.id,
    'email', rec.email,
    'username', rec.username,
    'full_name', rec.full_name,
    'password_configured', coalesce(rec.password_configured, false)
  );
end;
$$;

create or replace function public.profile_complete_setup(
  p_full_name text,
  p_mark_password boolean default true
)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  clean_name text := btrim(coalesce(p_full_name, ''));
  actor_email text;
  saved public.profiles;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  if char_length(clean_name) not between 2 and 120 then
    raise exception 'Nama lengkap harus antara 2 dan 120 karakter.';
  end if;

  select email into actor_email from auth.users where id = actor_id;

  insert into public.profiles (id, full_name, password_set_at)
  values (
    actor_id,
    clean_name,
    case when coalesce(p_mark_password, true) then statement_timestamp() else null end
  )
  on conflict (id) do update
    set full_name = excluded.full_name,
        password_set_at = case
          when coalesce(p_mark_password, true) then coalesce(public.profiles.password_set_at, statement_timestamp())
          else public.profiles.password_set_at
        end
  returning * into saved;

  return jsonb_build_object(
    'id', saved.id,
    'email', actor_email,
    'username', split_part(lower(coalesce(actor_email, '')), '@', 1),
    'full_name', saved.full_name,
    'password_configured', (saved.password_set_at is not null)
  );
end;
$$;

-- 2. Hierarki Workspace Organisasi (`EXECUTIVE` -> `DIVISION` -> `SUB_DIVISION`)
do $$
begin
  if not exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname = 'org_unit_type'
  ) then
    create type public.org_unit_type as enum ('EXECUTIVE', 'DIVISION', 'SUB_DIVISION');
  end if;
end;
$$;

alter table public.workspaces
  add column if not exists unit_type public.org_unit_type,
  add column if not exists parent_workspace_id uuid references public.workspaces(id) on delete restrict;

create index if not exists idx_workspaces_parent_workspace_id
  on public.workspaces (parent_workspace_id);

update public.workspaces
set unit_type = 'EXECUTIVE',
    parent_workspace_id = null
where kind = 'ORGANISASI' and unit_type is null;

alter table public.workspaces
  drop constraint if exists workspaces_hierarchy_check;

alter table public.workspaces
  add constraint workspaces_hierarchy_check check (
    (kind = 'PERSONAL' and unit_type is null and parent_workspace_id is null)
    or (kind = 'ORGANISASI' and unit_type = 'EXECUTIVE' and parent_workspace_id is null)
    or (
      kind = 'ORGANISASI'
      and unit_type in ('DIVISION', 'SUB_DIVISION')
      and parent_workspace_id is not null
      and parent_workspace_id <> id
    )
  );

create or replace function private.validate_workspace_hierarchy()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  parent_row record;
begin
  if new.kind = 'PERSONAL' then
    new.unit_type := null;
    new.parent_workspace_id := null;
    return new;
  end if;

  if new.unit_type is null then
    new.unit_type := 'EXECUTIVE';
  end if;

  if new.unit_type = 'EXECUTIVE' then
    if new.parent_workspace_id is not null then
      raise exception 'Workspace Eksekutif (PO) tidak boleh memiliki induk.';
    end if;
    return new;
  end if;

  select id, kind, unit_type into parent_row
  from public.workspaces
  where id = new.parent_workspace_id;

  if not found or parent_row.kind <> 'ORGANISASI' then
    raise exception 'Workspace induk tidak ditemukan atau bukan workspace organisasi.';
  end if;

  if new.unit_type = 'DIVISION' and parent_row.unit_type <> 'EXECUTIVE' then
    raise exception 'Workspace Divisi harus berada di bawah Workspace Eksekutif (PO).';
  end if;

  if new.unit_type = 'SUB_DIVISION' and parent_row.unit_type <> 'DIVISION' then
    raise exception 'Workspace Sub-Divisi harus berada di bawah Workspace Divisi.';
  end if;

  if tg_op = 'UPDATE'
    and (old.unit_type is distinct from new.unit_type or old.parent_workspace_id is distinct from new.parent_workspace_id)
    and exists (select 1 from public.workspaces c where c.parent_workspace_id = new.id) then
    raise exception 'Tingkat atau induk workspace yang sudah memiliki sub-unit tidak dapat diubah.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_validate_workspace_hierarchy on public.workspaces;
create trigger trg_validate_workspace_hierarchy
before insert or update on public.workspaces
for each row execute function private.validate_workspace_hierarchy();

-- 3. Mesin Otorisasi Cascading Terpusat
create or replace function private.position_rank(p public.organization_position)
returns integer
language sql immutable strict
set search_path = ''
as $$
  select case p
    when 'OWNER' then 0
    when 'PO' then 1
    when 'BPH' then 2
    when 'KADIV' then 3
    when 'WAKADIV' then 4
    when 'KASUBDIV' then 5
    when 'WAKASUBDIV' then 6
    when 'STAFF_AHLI' then 7
    when 'STAFF' then 8
    else 99
  end;
$$;

create or replace function private.effective_membership(p_workspace uuid, p_user uuid)
returns table (
  role public.workspace_role,
  "position" public.organization_position,
  workspace_kind public.workspace_kind,
  sub_event_id uuid,
  inherited boolean
)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  w record;
  exec_root uuid;
begin
  if p_workspace is null or p_user is null then
    return;
  end if;

  select ws.id, ws.kind, ws.unit_type, ws.parent_workspace_id
  into w
  from public.workspaces ws
  where ws.id = p_workspace;

  if not found then
    return;
  end if;

  if w.kind = 'PERSONAL' then
    return query
    select m.role, m.position, m.workspace_kind, m.sub_event_id, false as inherited
    from public.workspace_members m
    where m.workspace_id = p_workspace and m.user_id = p_user
    limit 1;
    return;
  end if;

  if w.unit_type = 'DIVISION' then
    exec_root := w.parent_workspace_id;
  elsif w.unit_type = 'SUB_DIVISION' then
    select parent_ws.parent_workspace_id into exec_root
    from public.workspaces parent_ws
    where parent_ws.id = w.parent_workspace_id;
  else
    exec_root := null;
  end if;

  return query
  with candidates as (
    -- Keanggotaan langsung pada workspace target
    select m.role, m.position, m.workspace_kind, m.sub_event_id, false as inherited
    from public.workspace_members m
    where m.workspace_id = p_workspace and m.user_id = p_user

    union all

    -- Cascading KADIV / WAKADIV dari Divisi induk ke seluruh Sub-Divisi anaknya
    select 'ADMIN'::public.workspace_role, pm.position, 'ORGANISASI'::public.workspace_kind, null::uuid, true as inherited
    from public.workspace_members pm
    where w.unit_type = 'SUB_DIVISION'
      and pm.workspace_id = w.parent_workspace_id
      and pm.user_id = p_user
      and pm.position in ('KADIV', 'WAKADIV')

    union all

    -- Cascading PO / BPH dari Workspace Eksekutif ke seluruh Divisi & Sub-Divisi
    select 'ADMIN'::public.workspace_role, em.position, 'ORGANISASI'::public.workspace_kind, null::uuid, true as inherited
    from public.workspace_members em
    where exec_root is not null
      and em.workspace_id = exec_root
      and em.user_id = p_user
      and em.position in ('PO', 'BPH')
  )
  select c.role, c.position, c.workspace_kind, c.sub_event_id, c.inherited
  from candidates c
  order by private.position_rank(c.position) asc, c.inherited asc
  limit 1;
end;
$$;

-- Helper RLS tanpa argumen p_user (menggunakan auth.uid() internal agar bebas IDOR & rekursi RLS)
create or replace function private.can_access_workspace(p_workspace uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.has_verified_its_email()
    and exists (select 1 from private.effective_membership(p_workspace, auth.uid()));
$$;

create or replace function private.can_read_sub_event(p_workspace uuid, p_sub_event uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.has_verified_its_email()
    and exists (
      select 1
      from private.effective_membership(p_workspace, auth.uid()) em
      where private.has_full_event_scope(em.position)
        or (em.position = 'STAFF' and em.sub_event_id = p_sub_event)
    );
$$;

-- Perbarui RLS pada public.workspaces & public.event_sub_events
drop policy if exists workspaces_read_member on public.workspaces;
create policy workspaces_read_member on public.workspaces
for select to authenticated
using ((select private.can_access_workspace(workspaces.id)));

drop policy if exists event_sub_events_read_assigned on public.event_sub_events;
create policy event_sub_events_read_assigned on public.event_sub_events
for select to authenticated
using ((select private.can_read_sub_event(event_sub_events.workspace_id, event_sub_events.id)));

-- 4. Perbarui seluruh helper modul agar mendukung cascading membership
create or replace function private.bootstrap_organization(p_name text, p_email text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  lead uuid := private.verified_account(p_email);
  workspace uuid;
begin
  insert into public.workspaces (name, kind, unit_type, parent_workspace_id)
  values (btrim(p_name), 'ORGANISASI', 'EXECUTIVE', null)
  returning id into workspace;

  insert into public.workspace_members (workspace_id, user_id, role, position)
  values (workspace, lead, 'ADMIN', 'PO');

  insert into private.workspace_audit (workspace_id, subject_id, action)
  values (workspace, lead, 'ORGANIZATION_CREATE');

  return workspace;
end;
$$;

create or replace function private.require_org_admin(p_workspace uuid)
returns void
language plpgsql stable
set search_path = ''
as $$
begin
  if not private.has_verified_its_email() or not exists (
    select 1
    from private.effective_membership(p_workspace, auth.uid()) em
    where em.workspace_kind = 'ORGANISASI' and em.role = 'ADMIN'
  ) then
    raise exception 'Hanya admin workspace organisasi yang dapat melakukan aksi ini.' using errcode = '42501';
  end if;
end;
$$;

create or replace function private.org_admin_position(p_workspace uuid)
returns public.organization_position
language plpgsql stable
set search_path = ''
as $$
declare
  actor_pos public.organization_position;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  select em.position into actor_pos
  from private.effective_membership(p_workspace, auth.uid()) em
  where em.workspace_kind = 'ORGANISASI' and em.role = 'ADMIN';

  if not found then
    raise exception 'Hanya admin workspace organisasi yang dapat melakukan aksi ini.' using errcode = '42501';
  end if;

  return actor_pos;
end;
$$;

create or replace function finance.require_position(p_workspace uuid)
returns public.organization_position
language plpgsql stable
set search_path = ''
as $$
declare
  pos public.organization_position;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  select em.position into pos
  from private.effective_membership(p_workspace, auth.uid()) em;

  if not found then
    raise exception 'Workspace tidak tersedia.' using errcode = '42501';
  end if;
  return pos;
end;
$$;

create or replace function finance.write_core(p_workspace uuid, p_action text, p_input jsonb, p_request uuid)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_position public.organization_position;
  rechecked_position public.organization_position;
  actor uuid := auth.uid();
  receipt finance.requests;
  result uuid;
  audit_data jsonb := '{}'::jsonb;
  audit_reason text;
begin
  if p_request is null or p_action is null or p_input is null
    or jsonb_typeof(p_input) <> 'object' or octet_length(p_input::text) > 65536 then
    raise exception 'Permintaan tidak valid.';
  end if;

  actor_position := finance.require_position(p_workspace);
  if not private.can_access_finance(actor_position)
    or (actor_position in ('KASUBDIV', 'WAKASUBDIV') and p_action <> 'TRANSACTION_SUBMIT') then
    raise exception 'Anda tidak memiliki izin untuk aksi keuangan ini.' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text, 2028));
  select em.position into rechecked_position
  from private.effective_membership(p_workspace, actor) em;
  if not found or rechecked_position <> actor_position then
    raise exception 'Keanggotaan telah berubah.' using errcode = '42501';
  end if;

  select * into receipt from finance.requests
  where workspace_id = p_workspace and actor_id = actor and request_id = p_request;
  if found then
    if receipt.action <> p_action or receipt.input <> p_input then
      raise exception 'Permintaan dengan ID ini sudah dipakai.';
    end if;
    return receipt.result;
  end if;

  case
    when p_action in ('TRANSACTION_SUBMIT', 'DUES_PAYMENT') then
      result := finance.submit(p_workspace, p_action, p_input);
    when p_action in ('APPROVE', 'REJECT', 'SELF_APPROVE', 'VOID') then
      result := finance.review(p_workspace, p_action, p_input);
      audit_reason := nullif(btrim(p_input->>'reason'), '');
    else
      result := finance.manage(p_workspace, p_action, p_input);
      audit_data := p_input;
  end case;

  insert into finance.audit (workspace_id, entity_id, action, actor_id, reason, self_approved, metadata)
  values (p_workspace, result, p_action, actor, audit_reason, p_action = 'SELF_APPROVE', audit_data);
  insert into finance.requests (workspace_id, actor_id, request_id, action, input, result)
  values (p_workspace, actor, p_request, p_action, p_input, result);
  return result;
end;
$$;

create or replace function event_ops.require_scope(p_workspace uuid, p_event uuid)
returns public.organization_position
language plpgsql stable
set search_path = ''
as $$
declare
  actor_position public.organization_position;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  select em.position into actor_position
  from private.effective_membership(p_workspace, auth.uid()) em
  join public.event_sub_events sub_event on sub_event.workspace_id = p_workspace and sub_event.id = p_event
  where private.has_full_event_scope(em.position)
     or (em.position = 'STAFF' and em.sub_event_id = p_event);

  if not found then raise exception 'Sub-event tidak tersedia.' using errcode = '42501'; end if;
  return actor_position;
end;
$$;

create or replace function event_ops.save_plan(p_workspace uuid, p_event uuid, p_command text, p_input jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  target uuid := nullif(p_input->>'id', '')::uuid;
  station uuid := nullif(p_input->>'station', '')::uuid;
  requested_owner uuid := nullif(p_input->>'owner', '')::uuid;
  edited uuid;
  requested_title text := btrim(p_input->>'title');
  requested_date text := nullif(btrim(coalesce(p_input->>'event_date', '')), '');
  start_time timestamptz;
  end_time timestamptz;
begin
  case p_command
    when 'EVENT_DATE_SET' then
      if requested_date is not null and requested_date !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        raise exception 'Gunakan format tanggal acara YYYY-MM-DD yang valid.';
      end if;
      update public.event_sub_events
      set event_date = requested_date::date
      where workspace_id = p_workspace and id = p_event
      returning id into edited;
    when 'STATION_SAVE' then
      if target is null then
        insert into event_ops.stations (workspace_id, sub_event_id, name, location)
        values (p_workspace, p_event, btrim(p_input->>'name'), nullif(btrim(p_input->>'location'), ''))
        returning id into edited;
      else
        update event_ops.stations set name = btrim(p_input->>'name'), location = nullif(btrim(p_input->>'location'), '')
        where workspace_id = p_workspace and sub_event_id = p_event and id = target returning id into edited;
      end if;
    when 'STATION_CHECK' then
      if jsonb_typeof(p_input->'ready') is distinct from 'boolean' then raise exception 'Pilih status kesiapan pos.'; end if;
      update event_ops.stations
      set ready = (p_input->>'ready')::boolean, checked_at = statement_timestamp(), checked_by = auth.uid()
      where workspace_id = p_workspace and sub_event_id = p_event and id = target returning id into edited;
    when 'RUNDOWN_SAVE' then
      start_time := event_ops.at_jakarta(p_input->>'start');
      end_time := event_ops.at_jakarta(p_input->>'end');
      if start_time is null or (end_time is not null and end_time <= start_time) then
        raise exception 'Waktu selesai harus setelah waktu mulai.';
      end if;
      if target is null then
        insert into event_ops.rundown (workspace_id, sub_event_id, title, starts_at, ends_at, station_id, note)
        values (p_workspace, p_event, requested_title, start_time, end_time, station, nullif(btrim(p_input->>'note'), ''))
        returning id into edited;
      else
        update event_ops.rundown item set title = requested_title, starts_at = start_time, ends_at = end_time,
          station_id = station, note = nullif(btrim(p_input->>'note'), '')
        where item.workspace_id = p_workspace and item.sub_event_id = p_event and item.id = target returning id into edited;
      end if;
    when 'TASK_SAVE' then
      if not exists (
        select 1
        from auth.users account
        cross join lateral private.effective_membership(p_workspace, account.id) em
        where account.id = requested_owner
          and account.email_confirmed_at is not null
          and private.is_its_email(account.email)
          and (private.has_full_event_scope(em.position) or em.sub_event_id = p_event)
      ) then raise exception 'Penanggung jawab harus memiliki akses ke sub-event ini.'; end if;
      if target is null then
        insert into event_ops.tasks (workspace_id, sub_event_id, title, station_id, owner_id)
        values (p_workspace, p_event, requested_title, station, requested_owner) returning id into edited;
      else
        update event_ops.tasks task set title = requested_title, station_id = station, owner_id = requested_owner
        where task.workspace_id = p_workspace and task.sub_event_id = p_event and task.id = target returning id into edited;
      end if;
    else raise exception 'Aksi Event Hub tidak dikenal.';
  end case;
  if edited is null then raise exception 'Data tidak ditemukan di sub-event ini.'; end if;
  return edited;
end;
$$;

create or replace function docs_ops.require_member(p_workspace uuid)
returns table (actor_position public.organization_position, actor_sub_event uuid)
language plpgsql stable
set search_path = ''
as $$
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  return query
  select em.position, em.sub_event_id
  from private.effective_membership(p_workspace, auth.uid()) em
  where em.workspace_kind = 'ORGANISASI';

  if not found then
    raise exception 'Workspace organisasi tidak tersedia.' using errcode = '42501';
  end if;
end;
$$;

create or replace function feed_ops.require_member(p_workspace uuid)
returns table (actor_position public.organization_position, actor_sub_event uuid)
language plpgsql stable
set search_path = ''
as $$
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  return query
  select em.position, em.sub_event_id
  from private.effective_membership(p_workspace, auth.uid()) em
  where em.workspace_kind = 'ORGANISASI';

  if not found then
    raise exception 'Workspace organisasi tidak tersedia.' using errcode = '42501';
  end if;
end;
$$;

create or replace function ops_core.require_member(p_workspace uuid)
returns table (actor_position public.organization_position, actor_sub_event uuid)
language plpgsql stable
set search_path = ''
as $$
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  return query
  select em.position, em.sub_event_id
  from private.effective_membership(p_workspace, auth.uid()) em
  where em.workspace_kind = 'ORGANISASI';

  if not found then
    raise exception 'Workspace organisasi tidak tersedia.' using errcode = '42501';
  end if;
end;
$$;

-- 5. Perbarui kelola anggota, pre-approved roster (termasuk full_name), & tampilkan nama lengkap
create or replace function public.workspace_roster(p_workspace uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform private.require_org_admin(p_workspace);
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', membership.user_id,
      'email', account.email,
      'full_name', prof.full_name,
      'role', membership.role,
      'position', membership.position,
      'sub_event_id', membership.sub_event_id,
      'verified', account.email_confirmed_at is not null and coalesce(private.is_its_email(account.email), false)
    ) order by private.position_rank(membership.position) asc, account.email), '[]')
    from public.workspace_members membership
    join auth.users account on account.id = membership.user_id
    left join public.profiles prof on prof.id = membership.user_id
    where membership.workspace_id = p_workspace
  );
end;
$$;

create or replace function private.claim_invites_for_user(p_user_id uuid, p_email text)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  clean_email text := lower(btrim(coalesce(p_email, '')));
  inv record;
  next_role public.workspace_role;
  claimed_count integer := 0;
begin
  if p_user_id is null or not private.is_its_email(clean_email) then
    return 0;
  end if;

  insert into public.profiles (id) values (p_user_id) on conflict (id) do nothing;

  for inv in
    select i.id, i.workspace_id, i.position, i.sub_event_id, i.full_name
    from private.workspace_invites i
    where i.email = clean_email and i.claimed_at is null
    order by i.workspace_id, i.created_at, i.id
  loop
    perform pg_advisory_xact_lock(hashtextextended(inv.workspace_id::text, 2028));

    if not exists (
      select 1 from private.workspace_invites
      where id = inv.id and claimed_at is null
    ) then
      continue;
    end if;

    if inv.full_name is not null then
      update public.profiles
      set full_name = coalesce(full_name, inv.full_name)
      where id = p_user_id;
    end if;

    next_role := case when private.is_org_admin_position(inv.position) then 'ADMIN' else 'MEMBER' end;

    insert into public.workspace_members (workspace_id, user_id, role, position, sub_event_id)
    values (inv.workspace_id, p_user_id, next_role, inv.position, inv.sub_event_id)
    on conflict (workspace_id, user_id) do nothing;

    update private.workspace_invites
    set claimed_at = statement_timestamp(), claimed_by = p_user_id
    where id = inv.id and claimed_at is null;

    insert into private.workspace_audit (workspace_id, actor_id, subject_id, action, changes)
    values (
      inv.workspace_id,
      p_user_id,
      p_user_id,
      'INVITE_CLAIM',
      jsonb_build_object('position', inv.position, 'sub_event_id', inv.sub_event_id)
    );

    claimed_count := claimed_count + 1;
  end loop;

  return claimed_count;
end;
$$;

create or replace function public.workspace_invites_list(p_workspace uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform private.require_org_admin(p_workspace);

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', inv.id,
      'email', inv.email,
      'full_name', inv.full_name,
      'position', inv.position,
      'sub_event_id', inv.sub_event_id,
      'sub_event', ev.name,
      'invited_by', private.display_label(inviter_prof.full_name, inviter.email),
      'created_at', inv.created_at
    ) order by inv.created_at desc, inv.email asc)
    from private.workspace_invites inv
    left join public.event_sub_events ev on ev.id = inv.sub_event_id
    left join auth.users inviter on inviter.id = inv.invited_by
    left join public.profiles inviter_prof on inviter_prof.id = inv.invited_by
    where inv.workspace_id = p_workspace
      and inv.claimed_at is null
  ), '[]'::jsonb);
end;
$$;

create or replace function public.workspace_invites_bulk_save(p_workspace uuid, p_rows jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  actor_pos public.organization_position;
  row_item jsonb;
  row_index integer := 0;
  row_email text;
  row_full_name text;
  row_pos_text text;
  row_pos public.organization_position;
  row_sub_event uuid;
  existing_user_id uuid;
  existing_invite_pos public.organization_position;
  next_role public.workspace_role;
  activated_count integer := 0;
  queued_count integer := 0;
  skipped_count integer := 0;
  rejected jsonb := '[]'::jsonb;
begin
  perform private.org_admin_position(p_workspace);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text, 2028));
  actor_pos := private.org_admin_position(p_workspace);

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Daftar panitia harus berupa array.';
  end if;
  if jsonb_array_length(p_rows) = 0 then
    raise exception 'Minimal masukkan 1 baris panitia.';
  end if;
  if jsonb_array_length(p_rows) > 350 then
    raise exception 'Maksimal 350 baris per unggahan CSV.';
  end if;

  for row_item in select value from jsonb_array_elements(p_rows) loop
    row_index := row_index + 1;
    row_email := lower(btrim(coalesce(row_item->>'email', '')));
    row_full_name := nullif(btrim(coalesce(row_item->>'full_name', '')), '');
    row_pos_text := upper(btrim(coalesce(row_item->>'position', '')));

    if row_full_name is not null and char_length(row_full_name) > 120 then
      row_full_name := left(row_full_name, 120);
    end if;

    if not private.is_its_email(row_email) then
      rejected := rejected || jsonb_build_object('row', row_index, 'email', row_email, 'reason', 'Harus email @student.its.ac.id.');
      continue;
    end if;

    if row_pos_text not in ('PO', 'BPH', 'KADIV', 'WAKADIV', 'KASUBDIV', 'WAKASUBDIV', 'STAFF_AHLI', 'STAFF') then
      rejected := rejected || jsonb_build_object('row', row_index, 'email', row_email, 'reason', 'Jabatan tidak valid.');
      continue;
    end if;
    row_pos := row_pos_text::public.organization_position;

    if not private.can_manage_position(actor_pos, row_pos) then
      rejected := rejected || jsonb_build_object('row', row_index, 'email', row_email, 'reason', 'Jabatan berada di luar wewenang Anda.');
      continue;
    end if;

    begin
      row_sub_event := nullif(btrim(coalesce(row_item->>'sub_event_id', '')), '')::uuid;
    exception when invalid_text_representation then
      rejected := rejected || jsonb_build_object('row', row_index, 'email', row_email, 'reason', 'ID sub-event tidak valid.');
      continue;
    end;

    if (row_pos = 'STAFF') <> (row_sub_event is not null) then
      rejected := rejected || jsonb_build_object(
        'row', row_index,
        'email', row_email,
        'reason', 'Staff wajib memiliki 1 sub-event; jabatan lain tidak boleh terikat 1 sub-event.'
      );
      continue;
    end if;

    if row_sub_event is not null and not exists (
      select 1 from public.event_sub_events e
      where e.workspace_id = p_workspace and e.id = row_sub_event
    ) then
      rejected := rejected || jsonb_build_object('row', row_index, 'email', row_email, 'reason', 'Sub-event tidak ditemukan di workspace ini.');
      continue;
    end if;

    select u.id into existing_user_id
    from auth.users u
    join public.profiles p on p.id = u.id
    where lower(u.email) = row_email and u.email_confirmed_at is not null
    limit 1;

    if existing_user_id is not null then
      if row_full_name is not null then
        update public.profiles
        set full_name = coalesce(full_name, row_full_name)
        where id = existing_user_id;
      end if;

      if exists (
        select 1 from public.workspace_members m
        where m.workspace_id = p_workspace and m.user_id = existing_user_id
      ) then
        skipped_count := skipped_count + 1;
        continue;
      end if;

      next_role := case when private.is_org_admin_position(row_pos) then 'ADMIN' else 'MEMBER' end;
      insert into public.workspace_members (workspace_id, user_id, role, position, sub_event_id)
      values (p_workspace, existing_user_id, next_role, row_pos, row_sub_event);

      update private.workspace_invites
      set claimed_at = statement_timestamp(), claimed_by = existing_user_id
      where workspace_id = p_workspace and email = row_email and claimed_at is null;

      insert into private.workspace_audit (workspace_id, actor_id, subject_id, action, changes)
      values (
        p_workspace, actor_id, existing_user_id, 'BULK_MEMBER_ADD',
        jsonb_build_object('position', row_pos, 'sub_event_id', row_sub_event)
      );
      activated_count := activated_count + 1;
    else
      select i.position into existing_invite_pos
      from private.workspace_invites i
      where i.workspace_id = p_workspace and i.email = row_email and i.claimed_at is null
      limit 1;

      if found then
        if not private.can_manage_position(actor_pos, existing_invite_pos) then
          rejected := rejected || jsonb_build_object('row', row_index, 'email', row_email, 'reason', 'Undangan sebelumnya berada di luar wewenang Anda.');
          continue;
        end if;
        update private.workspace_invites
        set position = row_pos,
            sub_event_id = row_sub_event,
            full_name = coalesce(row_full_name, full_name),
            invited_by = actor_id,
            created_at = statement_timestamp()
        where workspace_id = p_workspace and email = row_email and claimed_at is null;
      else
        insert into private.workspace_invites (workspace_id, email, full_name, position, sub_event_id, invited_by)
        values (p_workspace, row_email, row_full_name, row_pos, row_sub_event, actor_id);
      end if;
      queued_count := queued_count + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'activated', activated_count,
    'queued', queued_count,
    'skipped', skipped_count,
    'rejected', rejected
  );
end;
$$;

create or replace function public.workspace_member_write(
  p_workspace uuid,
  p_member uuid,
  p_email text,
  p_position public.organization_position,
  p_sub_event uuid,
  p_remove boolean
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_pos public.organization_position;
  current_member public.workspace_members;
  ws_unit public.org_unit_type;
  subject uuid;
  next_role public.workspace_role;
begin
  perform private.org_admin_position(p_workspace);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text, 2028));
  actor_pos := private.org_admin_position(p_workspace);

  select unit_type into ws_unit from public.workspaces where id = p_workspace;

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

  if current_member.user_id is not null and not private.can_manage_position(actor_pos, current_member.position) then
    raise exception 'Anda tidak memiliki wewenang untuk mengubah atau menghapus jabatan ini.' using errcode = '42501';
  end if;

  if not p_remove then
    if p_position is null or p_position = 'OWNER' then raise exception 'Pilih jabatan organisasi.'; end if;
    if not private.can_manage_position(actor_pos, p_position) then
      raise exception 'Anda tidak memiliki wewenang untuk menetapkan jabatan tersebut.' using errcode = '42501';
    end if;
    if (p_position = 'STAFF') <> (p_sub_event is not null) then
      raise exception 'Staff harus ditugaskan ke satu sub-event. Jabatan lain memiliki akses semua sub-event.';
    end if;
    if p_sub_event is not null and not exists (
      select 1 from public.event_sub_events where workspace_id = p_workspace and id = p_sub_event
    ) then raise exception 'Sub-event tidak tersedia di workspace ini.'; end if;
    next_role := case when private.is_org_admin_position(p_position) then 'ADMIN' else 'MEMBER' end;
  end if;

  -- Proteksi admin terakhir wajib di workspace EXECUTIVE (unit Divisi/Sub-Divisi tetap diawasi PO/BPH induk)
  if ws_unit = 'EXECUTIVE'
    and current_member.role = 'ADMIN'
    and (p_remove or next_role = 'MEMBER')
    and not exists (
      select 1 from public.workspace_members membership
      join auth.users account on account.id = membership.user_id
      where membership.workspace_id = p_workspace and membership.role = 'ADMIN' and membership.user_id <> subject
        and account.email_confirmed_at is not null and private.is_its_email(account.email)
    ) then
    raise exception 'Admin terakhir tidak dapat dicabut atau diturunkan jabatannya.';
  end if;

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
  values (
    p_workspace, auth.uid(), subject,
    case when p_remove then 'MEMBER_REMOVE' when p_member is null then 'MEMBER_ADD' else 'MEMBER_UPDATE' end,
    jsonb_build_object(
      'from', current_member.position, 'to', p_position,
      'old_sub_event', current_member.sub_event_id, 'new_sub_event', p_sub_event
    )
  );
  return subject;
end;
$$;

-- 6. RPC Pembuatan & Pengelolaan Unit Workspace (Divisi & Sub-Divisi) + Fast Single-Trip Read
create or replace function public.workspace_unit_create(
  p_parent_workspace uuid,
  p_name text,
  p_unit_type public.org_unit_type
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_pos public.organization_position;
  parent_row record;
  clean_name text := btrim(coalesce(p_name, ''));
  new_id uuid;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  if p_unit_type not in ('DIVISION', 'SUB_DIVISION') then
    raise exception 'Jenis unit harus DIVISION atau SUB_DIVISION.';
  end if;

  if char_length(clean_name) not between 1 and 120 then
    raise exception 'Nama unit workspace harus antara 1 dan 120 karakter.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_parent_workspace::text, 2028));

  select id, kind, unit_type into parent_row
  from public.workspaces
  where id = p_parent_workspace;

  if not found or parent_row.kind <> 'ORGANISASI' then
    raise exception 'Workspace induk tidak ditemukan.' using errcode = '42501';
  end if;

  actor_pos := private.org_admin_position(p_parent_workspace);

  if p_unit_type = 'DIVISION' then
    if parent_row.unit_type <> 'EXECUTIVE' then
      raise exception 'Divisi hanya dapat dibuat di bawah Workspace Eksekutif (PO).';
    end if;
    if actor_pos not in ('PO', 'BPH') then
      raise exception 'Hanya PO atau BPH yang dapat membuat workspace Divisi.' using errcode = '42501';
    end if;
  else
    if parent_row.unit_type <> 'DIVISION' then
      raise exception 'Sub-Divisi hanya dapat dibuat di bawah Workspace Divisi.';
    end if;
    if actor_pos not in ('PO', 'BPH', 'KADIV', 'WAKADIV') then
      raise exception 'Hanya PO, BPH, Kadiv, atau Wakadiv yang dapat membuat workspace Sub-Divisi.' using errcode = '42501';
    end if;
  end if;

  if exists (
    select 1
    from public.workspaces w
    where w.parent_workspace_id = p_parent_workspace
      and lower(btrim(w.name)) = lower(clean_name)
  ) then
    raise exception 'Nama unit tersebut sudah terdaftar di bawah induk ini.';
  end if;

  insert into public.workspaces (name, kind, unit_type, parent_workspace_id)
  values (clean_name, 'ORGANISASI', p_unit_type, p_parent_workspace)
  returning id into new_id;

  insert into private.workspace_audit (workspace_id, actor_id, subject_id, action, changes)
  values (
    new_id,
    auth.uid(),
    auth.uid(),
    case when p_unit_type = 'DIVISION' then 'DIVISION_CREATE' else 'SUB_DIVISION_CREATE' end,
    jsonb_build_object('parent_workspace_id', p_parent_workspace, 'name', clean_name, 'unit_type', p_unit_type)
  );

  return new_id;
end;
$$;

create or replace function public.workspace_unit_rename(
  p_workspace uuid,
  p_name text
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_pos public.organization_position;
  ws_row record;
  clean_name text := btrim(coalesce(p_name, ''));
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;
  if char_length(clean_name) not between 1 and 120 then
    raise exception 'Nama workspace harus antara 1 dan 120 karakter.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text, 2028));
  actor_pos := private.org_admin_position(p_workspace);

  select id, kind, unit_type, parent_workspace_id, name into ws_row
  from public.workspaces where id = p_workspace;
  if not found or ws_row.kind <> 'ORGANISASI' then
    raise exception 'Workspace organisasi tidak ditemukan.';
  end if;

  if ws_row.unit_type in ('EXECUTIVE', 'DIVISION') and actor_pos not in ('PO', 'BPH') then
    raise exception 'Hanya PO atau BPH yang dapat mengganti nama workspace ini.' using errcode = '42501';
  end if;

  update public.workspaces set name = clean_name where id = p_workspace;

  insert into private.workspace_audit (workspace_id, actor_id, subject_id, action, changes)
  values (p_workspace, auth.uid(), auth.uid(), 'WORKSPACE_RENAME', jsonb_build_object('from', ws_row.name, 'to', clean_name));

  return p_workspace;
end;
$$;

-- Helper internal: daftar semua workspace yang dapat diakses oleh pengguna (langsung + cascading)
create or replace function private.accessible_workspaces_for(p_user uuid)
returns table (
  workspace_id uuid,
  name text,
  kind public.workspace_kind,
  unit_type public.org_unit_type,
  parent_workspace_id uuid,
  parent_name text,
  role public.workspace_role,
  "position" public.organization_position,
  sub_event_id uuid,
  inherited boolean
)
language sql stable security definer
set search_path = ''
as $$
  with candidate_ids as (
    -- 1) Keanggotaan langsung
    select m.workspace_id from public.workspace_members m where m.user_id = p_user

    union

    -- 2) Divisi di bawah Eksekutif tempat user adalah PO / BPH
    select d.id as workspace_id
    from public.workspace_members m
    join public.workspaces e on e.id = m.workspace_id and e.unit_type = 'EXECUTIVE'
    join public.workspaces d on d.parent_workspace_id = e.id and d.unit_type = 'DIVISION'
    where m.user_id = p_user and m.position in ('PO', 'BPH')

    union

    -- 3) Sub-Divisi di bawah Eksekutif tempat user adalah PO / BPH
    select s.id as workspace_id
    from public.workspace_members m
    join public.workspaces e on e.id = m.workspace_id and e.unit_type = 'EXECUTIVE'
    join public.workspaces d on d.parent_workspace_id = e.id and d.unit_type = 'DIVISION'
    join public.workspaces s on s.parent_workspace_id = d.id and s.unit_type = 'SUB_DIVISION'
    where m.user_id = p_user and m.position in ('PO', 'BPH')

    union

    -- 4) Sub-Divisi di bawah Divisi tempat user adalah KADIV / WAKADIV
    select s.id as workspace_id
    from public.workspace_members m
    join public.workspaces d on d.id = m.workspace_id and d.unit_type = 'DIVISION'
    join public.workspaces s on s.parent_workspace_id = d.id and s.unit_type = 'SUB_DIVISION'
    where m.user_id = p_user and m.position in ('KADIV', 'WAKADIV')
  )
  select
    w.id as workspace_id,
    w.name,
    w.kind,
    w.unit_type,
    w.parent_workspace_id,
    pw.name as parent_name,
    em.role,
    em.position,
    em.sub_event_id,
    em.inherited
  from candidate_ids cid
  join public.workspaces w on w.id = cid.workspace_id
  left join public.workspaces pw on pw.id = w.parent_workspace_id
  cross join lateral private.effective_membership(w.id, p_user) em;
$$;

create or replace function public.workspace_list_accessible()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  prof_rec record;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  select
    u.id,
    u.email,
    split_part(lower(u.email), '@', 1) as username,
    p.full_name,
    (p.password_set_at is not null) as password_configured
  into prof_rec
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = actor_id;

  return jsonb_build_object(
    'profile', jsonb_build_object(
      'id', prof_rec.id,
      'email', prof_rec.email,
      'username', prof_rec.username,
      'full_name', prof_rec.full_name,
      'password_configured', coalesce(prof_rec.password_configured, false)
    ),
    'workspaces', coalesce((
      select jsonb_agg(jsonb_build_object(
        'workspace_id', aw.workspace_id,
        'name', aw.name,
        'kind', aw.kind,
        'unit_type', aw.unit_type,
        'parent_workspace_id', aw.parent_workspace_id,
        'parent_name', aw.parent_name,
        'role', aw.role,
        'position', aw.position,
        'sub_event_id', aw.sub_event_id,
        'inherited', aw.inherited,
        'can_create_child', (
          (aw.unit_type = 'EXECUTIVE' and aw.position in ('PO', 'BPH'))
          or (aw.unit_type = 'DIVISION' and aw.position in ('PO', 'BPH', 'KADIV', 'WAKADIV'))
        ),
        'member_count', (
          select count(*)::integer from public.workspace_members wm where wm.workspace_id = aw.workspace_id
        ),
        'sub_event_count', (
          select count(*)::integer
          from public.event_sub_events se
          where se.workspace_id = aw.workspace_id
            and (private.has_full_event_scope(aw.position) or se.id = aw.sub_event_id)
        ),
        'child_count', (
          select count(*)::integer from public.workspaces cw where cw.parent_workspace_id = aw.workspace_id
        ),
        'can_access_finance', private.can_access_finance(aw.position),
        'balance', case
          when private.can_access_finance(aw.position) then trim_scale(coalesce((
            select sum(case when t.kind = 'INCOME' then t.amount else -t.amount end)
            from finance.transactions t
            where t.workspace_id = aw.workspace_id and t.status = 'APPROVED'
          ), 0))::text
          else null
        end,
        'pending_finance_count', case
          when private.can_access_finance(aw.position) then (
            select count(*)::integer
            from finance.transactions t
            where t.workspace_id = aw.workspace_id and t.status = 'PENDING'
          )
          else 0
        end,
        'pending_progress_count', case
          when aw.kind = 'ORGANISASI' then (
            select count(*)::integer
            from event_ops.progress_updates pu
            where pu.workspace_id = aw.workspace_id
              and pu.status = 'PENDING'
              and (private.has_full_event_scope(aw.position) or pu.sub_event_id = aw.sub_event_id)
          )
          else 0
        end,
        'stations_total', case
          when aw.kind = 'ORGANISASI' then (
            select count(*)::integer
            from event_ops.stations st
            where st.workspace_id = aw.workspace_id
              and (private.has_full_event_scope(aw.position) or st.sub_event_id = aw.sub_event_id)
          )
          else 0
        end,
        'stations_ready', case
          when aw.kind = 'ORGANISASI' then (
            select count(*)::integer
            from event_ops.stations st
            where st.workspace_id = aw.workspace_id
              and st.ready
              and (private.has_full_event_scope(aw.position) or st.sub_event_id = aw.sub_event_id)
          )
          else 0
        end,
        'tasks_total', case
          when aw.kind = 'ORGANISASI' then (
            select count(*)::integer
            from event_ops.tasks tk
            where tk.workspace_id = aw.workspace_id
              and (private.has_full_event_scope(aw.position) or tk.sub_event_id = aw.sub_event_id)
          )
          else 0
        end,
        'tasks_avg_progress', case
          when aw.kind = 'ORGANISASI' then coalesce((
            select round(avg(tk.progress))::integer
            from event_ops.tasks tk
            where tk.workspace_id = aw.workspace_id
              and (private.has_full_event_scope(aw.position) or tk.sub_event_id = aw.sub_event_id)
          ), 0)
          else 0
        end
      ) order by
        case aw.kind when 'ORGANISASI' then 1 else 2 end,
        case aw.unit_type when 'EXECUTIVE' then 1 when 'DIVISION' then 2 when 'SUB_DIVISION' then 3 else 4 end,
        lower(aw.name),
        aw.workspace_id
      )
      from private.accessible_workspaces_for(actor_id) aw
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.workspace_context(p_workspace uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  em record;
  ws record;
  parent_ws record;
  exec_ws record;
  prof record;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  select * into em from private.effective_membership(p_workspace, actor_id);
  if not found then
    return null;
  end if;

  select id, name, kind, unit_type, parent_workspace_id
  into ws
  from public.workspaces
  where id = p_workspace;

  if ws.parent_workspace_id is not null then
    select id, name, unit_type, parent_workspace_id
    into parent_ws
    from public.workspaces
    where id = ws.parent_workspace_id;
  end if;

  if ws.unit_type = 'EXECUTIVE' then
    exec_ws := ws;
  elsif ws.unit_type = 'DIVISION' and parent_ws.id is not null then
    select id, name into exec_ws from public.workspaces where id = parent_ws.id;
  elsif ws.unit_type = 'SUB_DIVISION' and parent_ws.parent_workspace_id is not null then
    select id, name into exec_ws from public.workspaces where id = parent_ws.parent_workspace_id;
  end if;

  select
    u.email,
    split_part(lower(u.email), '@', 1) as username,
    p.full_name,
    (p.password_set_at is not null) as password_configured
  into prof
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = actor_id;

  return jsonb_build_object(
    'workspace_id', ws.id,
    'name', ws.name,
    'kind', ws.kind,
    'unit_type', ws.unit_type,
    'parent_workspace_id', ws.parent_workspace_id,
    'parent_name', parent_ws.name,
    'executive_workspace_id', exec_ws.id,
    'executive_name', exec_ws.name,
    'role', em.role,
    'position', em.position,
    'sub_event_id', em.sub_event_id,
    'inherited', em.inherited,
    'user_email', prof.email,
    'user_username', prof.username,
    'user_full_name', prof.full_name,
    'password_configured', coalesce(prof.password_configured, false),
    'can_create_child', (
      (ws.unit_type = 'EXECUTIVE' and em.position in ('PO', 'BPH'))
      or (ws.unit_type = 'DIVISION' and em.position in ('PO', 'BPH', 'KADIV', 'WAKADIV'))
    ),
    'children', case
      when ws.kind = 'ORGANISASI' and ws.unit_type in ('EXECUTIVE', 'DIVISION') then coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', cw.id,
          'name', cw.name,
          'unit_type', cw.unit_type,
          'member_count', (select count(*)::integer from public.workspace_members wm where wm.workspace_id = cw.id),
          'sub_event_count', (select count(*)::integer from public.event_sub_events se where se.workspace_id = cw.id),
          'child_count', (select count(*)::integer from public.workspaces gcw where gcw.parent_workspace_id = cw.id),
          'can_access_finance', private.can_access_finance(cem.position),
          'balance', case
            when private.can_access_finance(cem.position) then trim_scale(coalesce((
              select sum(case when t.kind = 'INCOME' then t.amount else -t.amount end)
              from finance.transactions t
              where t.workspace_id = cw.id and t.status = 'APPROVED'
            ), 0))::text
            else null
          end,
          'pending_finance_count', case
            when private.can_access_finance(cem.position) then (
              select count(*)::integer from finance.transactions t
              where t.workspace_id = cw.id and t.status = 'PENDING'
            )
            else 0
          end,
          'pending_progress_count', (
            select count(*)::integer from event_ops.progress_updates pu
            where pu.workspace_id = cw.id and pu.status = 'PENDING'
          ),
          'tasks_avg_progress', coalesce((
            select round(avg(tk.progress))::integer from event_ops.tasks tk where tk.workspace_id = cw.id
          ), 0)
        ) order by lower(cw.name), cw.id)
        from public.workspaces cw
        cross join lateral private.effective_membership(cw.id, actor_id) cem
        where cw.parent_workspace_id = ws.id
      ), '[]'::jsonb)
      else '[]'::jsonb
    end,
    'switcher', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', aw.workspace_id,
        'name', aw.name,
        'unit_type', aw.unit_type,
        'parent_workspace_id', aw.parent_workspace_id,
        'position', aw.position
      ) order by
        case aw.unit_type when 'EXECUTIVE' then 1 when 'DIVISION' then 2 when 'SUB_DIVISION' then 3 else 4 end,
        lower(aw.name),
        aw.workspace_id
      )
      from private.accessible_workspaces_for(actor_id) aw
      where aw.kind = 'ORGANISASI'
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.workspace_executive_overview()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'workspace_id', aw.workspace_id,
      'can_access_finance', private.can_access_finance(aw.position),
      'balance', case
        when private.can_access_finance(aw.position) then trim_scale(coalesce((
          select sum(case when t.kind = 'INCOME' then t.amount else -t.amount end)
          from finance.transactions t
          where t.workspace_id = aw.workspace_id and t.status = 'APPROVED'
        ), 0))::text
        else null
      end,
      'pending_finance_count', case
        when private.can_access_finance(aw.position) then (
          select count(*)::integer
          from finance.transactions t
          where t.workspace_id = aw.workspace_id and t.status = 'PENDING'
        )
        else 0
      end,
      'pending_progress_count', (
        select count(*)::integer
        from event_ops.progress_updates pu
        where pu.workspace_id = aw.workspace_id
          and pu.status = 'PENDING'
          and (private.has_full_event_scope(aw.position) or pu.sub_event_id = aw.sub_event_id)
      ),
      'stations_total', (
        select count(*)::integer
        from event_ops.stations st
        where st.workspace_id = aw.workspace_id
          and (private.has_full_event_scope(aw.position) or st.sub_event_id = aw.sub_event_id)
      ),
      'stations_ready', (
        select count(*)::integer
        from event_ops.stations st
        where st.workspace_id = aw.workspace_id
          and st.ready
          and (private.has_full_event_scope(aw.position) or st.sub_event_id = aw.sub_event_id)
      ),
      'tasks_total', (
        select count(*)::integer
        from event_ops.tasks tk
        where tk.workspace_id = aw.workspace_id
          and (private.has_full_event_scope(aw.position) or tk.sub_event_id = aw.sub_event_id)
      ),
      'tasks_avg_progress', coalesce((
        select round(avg(tk.progress))::integer
        from event_ops.tasks tk
        where tk.workspace_id = aw.workspace_id
          and (private.has_full_event_scope(aw.position) or tk.sub_event_id = aw.sub_event_id)
      ), 0)
    ) order by aw.workspace_id)
    from private.accessible_workspaces_for(auth.uid()) aw
    where aw.kind = 'ORGANISASI'
  ), '[]'::jsonb);
end;
$$;

-- 7. Tampilkan Nama Lengkap (fallback ke NRP) di finance_detail, event_hub_detail, feed_list, ops_overview, handoff_snapshot
create or replace function public.finance_detail(p_workspace uuid, p_page integer default 0)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_position public.organization_position := finance.require_position(p_workspace);
  page_offset integer := least(greatest(coalesce(p_page, 0), 0), 100000) * 25;
begin
  if not private.can_access_finance(actor_position) then
    raise exception 'Detail kas dan arus cash flow hanya tersedia untuk Kasubdiv/Wakasubdiv ke atas.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'status_counts', (
      select coalesce(jsonb_object_agg(bucket.status, bucket.total), '{}')
      from (
        select status, count(*) as total from finance.transactions where workspace_id = p_workspace group by status
      ) bucket
    ),
    'above_average', (
      select coalesce(jsonb_agg(to_jsonb(expense) order by expense.day desc, expense.id desc), '[]')
      from (
        select id, day, note, trim_scale(amount)::text as amount from finance.transactions
        where workspace_id = p_workspace and status = 'APPROVED' and kind = 'EXPENSE'
          and amount > (select avg(amount) from finance.transactions
            where workspace_id = p_workspace and status = 'APPROVED' and kind = 'EXPENSE')
        order by day desc, id desc limit 10
      ) expense
    ),
    'monthly', (
      select coalesce(jsonb_agg(to_jsonb(month_totals) order by month_totals.month desc), '[]')
      from (
        select to_char(entry.day, 'YYYY-MM') as month,
          trim_scale(coalesce(sum(entry.amount) filter (where entry.kind = 'INCOME'), 0))::text as income,
          trim_scale(coalesce(sum(entry.amount) filter (where entry.kind in ('EXPENSE', 'SETORAN')), 0))::text as outgoing,
          trim_scale(sum(case when entry.kind = 'INCOME' then entry.amount else -entry.amount end))::text as balance
        from finance.transactions entry
        where entry.workspace_id = p_workspace and entry.status = 'APPROVED'
        group by to_char(entry.day, 'YYYY-MM')
      ) month_totals
    ),
    'transactions', (
      select coalesce(jsonb_agg(to_jsonb(page_row) order by page_row.day desc, page_row.created_at desc, page_row.id desc), '[]')
      from (
        select entry.id, entry.day, entry.created_at, entry.created_by, entry.status, entry.kind,
          trim_scale(entry.amount)::text as amount, entry.note, entry.receipt_url,
          category.name as category, detail.name as category_detail,
          private.display_label(creator_prof.full_name, creator.email) as maker, entry.self_approved,
          coalesce((
            select jsonb_agg(jsonb_build_object(
              'action', audit.action, 'at', audit.at,
              'actor', private.display_label(acc_prof.full_name, account.email),
              'reason', audit.reason, 'self_approved', audit.self_approved
            ) order by audit.id)
            from finance.audit audit
            join auth.users account on account.id = audit.actor_id
            left join public.profiles acc_prof on acc_prof.id = audit.actor_id
            where audit.entity_id = entry.id and audit.workspace_id = p_workspace
          ), '[]') as audit
        from finance.transactions entry
        join finance.categories category on category.id = entry.category_id
        join auth.users creator on creator.id = entry.created_by
        left join public.profiles creator_prof on creator_prof.id = entry.created_by
        left join finance.category_details detail on detail.id = entry.detail_id
        where entry.workspace_id = p_workspace
        order by entry.day desc, entry.created_at desc, entry.id desc
        limit 25 offset page_offset
      ) page_row
    ),
    'has_next', exists (
      select 1 from finance.transactions where workspace_id = p_workspace offset page_offset + 25 limit 1
    ),
    'categories', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', category.id, 'name', category.name, 'kind', category.kind, 'archived', category.archived_at is not null,
        'approved_total', trim_scale(coalesce((
          select sum(entry.amount) from finance.transactions entry
          where entry.workspace_id = p_workspace and entry.category_id = category.id and entry.status = 'APPROVED'
        ), 0))::text,
        'details', coalesce((select jsonb_agg(jsonb_build_object(
          'id', detail.id, 'name', detail.name, 'archived', detail.archived_at is not null) order by detail.name)
          from finance.category_details detail where detail.category_id = category.id), '[]')
      ) order by category.name), '[]')
      from finance.categories category where category.workspace_id = p_workspace
    ),
    'budgets', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', budget.id, 'name', budget.name, 'category', category.name, 'archived', budget.archived_at is not null,
        'start_day', budget.start_day, 'end_day', budget.end_day,
        'amount', trim_scale(budget.amount)::text, 'realized', trim_scale(finance.amount_used(budget))::text
      ) order by budget.start_day desc, budget.name), '[]')
      from finance.budgets budget join finance.categories category on category.id = budget.category_id
      where budget.workspace_id = p_workspace
    ),
    'goals', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', goal.id, 'name', goal.name, 'amount', trim_scale(goal.amount)::text, 'target_day', goal.target_day,
        'collected', trim_scale(totals.collected)::text, 'completed', totals.collected >= goal.amount
      ) order by goal.name), '[]')
      from finance.goals goal
      cross join lateral (select finance.goal_collected(p_workspace, goal.id) as collected) totals
      where goal.workspace_id = p_workspace
    ),
    'dues', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', due.id, 'name', due.name, 'amount', trim_scale(due.amount)::text, 'due_day', due.due_day,
        'paid', totals.paid, 'participants', totals.participants, 'shares', totals.shares,
        'overdue', coalesce(due.due_day < (statement_timestamp() at time zone 'Asia/Jakarta')::date, false)
          and totals.paid < totals.participants
      ) order by due.name), '[]')
      from finance.dues due
      cross join lateral (
        select count(*) as participants, count(*) filter (where payment.status = 'APPROVED') as paid,
          coalesce(jsonb_agg(jsonb_build_object(
            'member', share.member_id,
            'label', private.display_label(acc_prof.full_name, account.email),
            'status', coalesce(payment.status::text, 'BELUM')
          ) order by account.email), '[]') as shares
        from finance.dues_shares share
        join auth.users account on account.id = share.member_id
        left join public.profiles acc_prof on acc_prof.id = share.member_id
        left join finance.transactions payment
          on payment.dues_id = share.dues_id and payment.member_id = share.member_id
          and payment.status in ('PENDING', 'APPROVED')
        where share.dues_id = due.id
      ) totals
      where due.workspace_id = p_workspace
    ),
    'members', case when private.is_org_admin_position(actor_position) then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', membership.user_id,
        'label', private.display_label(acc_prof.full_name, account.email)
      ) order by account.email), '[]')
      from public.workspace_members membership
      join auth.users account on account.id = membership.user_id
      left join public.profiles acc_prof on acc_prof.id = membership.user_id
      where membership.workspace_id = p_workspace
    ) else '[]'::jsonb end
  );
end;
$$;

create or replace function public.event_hub_detail(p_workspace uuid, p_event uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_position public.organization_position := event_ops.require_scope(p_workspace, p_event);
  ws_row record;
  exec_root uuid;
begin
  select unit_type, parent_workspace_id into ws_row from public.workspaces where id = p_workspace;
  if ws_row.unit_type = 'DIVISION' then
    exec_root := ws_row.parent_workspace_id;
  elsif ws_row.unit_type = 'SUB_DIVISION' then
    select parent_workspace_id into exec_root from public.workspaces where id = ws_row.parent_workspace_id;
  end if;

  return jsonb_build_object(
    'stations', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', station.id, 'name', station.name, 'location', station.location, 'ready', station.ready,
        'checked_at', station.checked_at,
        'checked_by', private.display_label(checker_prof.full_name, checker.email)
      ) order by station.name, station.id), '[]')
      from event_ops.stations station
      left join auth.users checker on checker.id = station.checked_by
      left join public.profiles checker_prof on checker_prof.id = station.checked_by
      where station.workspace_id = p_workspace and station.sub_event_id = p_event
    ),
    'rundown', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', item.id, 'title', item.title, 'station', station.name, 'station_id', item.station_id,
        'start', to_char(item.starts_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI'),
        'end', to_char(item.ends_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI'),
        'note', item.note
      ) order by item.starts_at, item.id), '[]')
      from event_ops.rundown item left join event_ops.stations station on station.id = item.station_id
      where item.workspace_id = p_workspace and item.sub_event_id = p_event
    ),
    'tasks', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', task.id, 'title', task.title, 'station', station.name, 'station_id', task.station_id,
        'owner_id', task.owner_id,
        'owner', private.display_label(owner_prof.full_name, owner.email),
        'progress', task.progress, 'history', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', proposal.id, 'previous_progress', proposal.previous_progress, 'progress', proposal.progress,
            'status', proposal.status, 'note', proposal.note, 'proposed_at', proposal.proposed_at,
            'proposed_by', private.display_label(author_prof.full_name, author.email),
            'reviewed_at', proposal.reviewed_at,
            'reviewed_by', private.display_label(reviewer_prof.full_name, reviewer.email),
            'review_note', proposal.review_note
          ) order by proposal.proposed_at desc, proposal.id desc)
          from event_ops.progress_updates proposal
          join auth.users author on author.id = proposal.proposed_by
          left join public.profiles author_prof on author_prof.id = proposal.proposed_by
          left join auth.users reviewer on reviewer.id = proposal.reviewed_by
          left join public.profiles reviewer_prof on reviewer_prof.id = proposal.reviewed_by
          where proposal.task_id = task.id
        ), '[]')
      ) order by task.title, task.id), '[]')
      from event_ops.tasks task
      join auth.users owner on owner.id = task.owner_id
      left join public.profiles owner_prof on owner_prof.id = task.owner_id
      left join event_ops.stations station on station.id = task.station_id
      where task.workspace_id = p_workspace and task.sub_event_id = p_event
    ),
    'members', case when private.can_manage_event(actor_position) then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', eligible.user_id,
        'label', private.display_label(eligible.full_name, eligible.email)
      ) order by eligible.email), '[]')
      from (
        select distinct account.id as user_id, account.email, acc_prof.full_name
        from (
          select m.user_id from public.workspace_members m
          where m.workspace_id = p_workspace
            and (private.has_full_event_scope(m.position) or m.sub_event_id = p_event)
          union
          select pm.user_id from public.workspace_members pm
          where ws_row.unit_type = 'SUB_DIVISION'
            and pm.workspace_id = ws_row.parent_workspace_id
            and pm.position in ('KADIV', 'WAKADIV')
          union
          select em.user_id from public.workspace_members em
          where exec_root is not null
            and em.workspace_id = exec_root
            and em.position in ('PO', 'BPH')
        ) uids
        join auth.users account on account.id = uids.user_id
        left join public.profiles acc_prof on acc_prof.id = uids.user_id
        where account.email_confirmed_at is not null and private.is_its_email(account.email)
      ) eligible
    ) else '[]'::jsonb end
  );
end;
$$;

create or replace function public.feed_list(p_workspace uuid, p_sub_event uuid default null, p_limit integer default 30)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_row record;
  safe_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
begin
  select * into actor_row from feed_ops.require_member(p_workspace);

  return coalesce((
    select jsonb_agg(item_row order by item_row.created_at desc, item_row.id desc)
    from (
      select
        item.id,
        item.workspace_id,
        item.sub_event_id,
        sub_event.name as sub_event,
        item.kind,
        item.title,
        item.body,
        private.display_label(author_prof.full_name, author.email) as author,
        item.created_at,
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', delivery.id,
            'channel', delivery.channel,
            'target', delivery.target,
            'status', delivery.status,
            'detail', delivery.detail,
            'sent_at', delivery.sent_at
          ) order by delivery.sent_at desc, delivery.id desc)
          from feed_ops.deliveries delivery
          where delivery.feed_item_id = item.id
        ), '[]'::jsonb) as deliveries,
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'user_id', ack.user_id,
            'actor', private.display_label(ack_prof.full_name, ack_user.email),
            'pos_label', ack.pos_label,
            'acknowledged_at', ack.acknowledged_at
          ) order by ack.acknowledged_at asc, ack.user_id asc)
          from feed_ops.acknowledgements ack
          join auth.users ack_user on ack_user.id = ack.user_id
          left join public.profiles ack_prof on ack_prof.id = ack.user_id
          where ack.feed_item_id = item.id
        ), '[]'::jsonb) as acknowledgements
      from feed_ops.items item
      join auth.users author on author.id = item.author_id
      left join public.profiles author_prof on author_prof.id = item.author_id
      left join public.event_sub_events sub_event on sub_event.id = item.sub_event_id
      where item.workspace_id = p_workspace
        and (p_sub_event is null or item.sub_event_id = p_sub_event)
        and (
          private.has_full_event_scope(actor_row.actor_position)
          or item.sub_event_id is null
          or item.sub_event_id = actor_row.actor_sub_event
        )
      order by item.created_at desc, item.id desc
      limit safe_limit
    ) as item_row
  ), '[]'::jsonb);
end;
$$;

create or replace function public.ops_overview(p_workspace uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_row record;
  can_read_finance boolean;
  full_scope boolean;
begin
  select * into actor_row from ops_core.require_member(p_workspace);
  can_read_finance := private.can_access_finance(actor_row.actor_position);
  full_scope := private.has_full_event_scope(actor_row.actor_position);

  return jsonb_build_object(
    'forda', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id,
        'region_name', f.region_name,
        'coordinator', f.coordinator,
        'school_permit_status', f.school_permit_status,
        'target_participants', f.target_participants,
        'confirmed_participants', f.confirmed_participants,
        'subsidy_status', f.subsidy_status,
        'drive_url', f.drive_url,
        'note', f.note,
        'updated_by', private.display_label(acc_prof.full_name, account.email),
        'updated_at', f.updated_at
      ) order by lower(f.region_name), f.id)
      from ops_core.forda_regions f
      left join auth.users account on account.id = f.updated_by
      left join public.profiles acc_prof on acc_prof.id = f.updated_by
      where f.workspace_id = p_workspace
    ), '[]'::jsonb),
    'permits', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'sub_event_id', p.sub_event_id,
        'sub_event', sub_event.name,
        'unit_name', p.unit_name,
        'title', p.title,
        'pic_name', p.pic_name,
        'stage', p.stage,
        'target_date', p.target_date,
        'doc_url', p.doc_url,
        'note', p.note,
        'updated_by', private.display_label(acc_prof.full_name, account.email),
        'updated_at', p.updated_at
      ) order by
        case p.stage
          when 'DRAFT' then 1
          when 'PARAF_PO' then 2
          when 'DIRMAWA' then 3
          when 'DEKANAT' then 4
          when 'TERBIT' then 5
        end,
        p.target_date nulls last,
        lower(p.unit_name),
        p.id
      )
      from ops_core.permits p
      left join public.event_sub_events sub_event on sub_event.id = p.sub_event_id
      left join auth.users account on account.id = p.updated_by
      left join public.profiles acc_prof on acc_prof.id = p.updated_by
      where p.workspace_id = p_workspace
        and (
          full_scope
          or p.sub_event_id is null
          or p.sub_event_id = actor_row.actor_sub_event
        )
    ), '[]'::jsonb),
    'sponsors', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'sponsor_name', s.sponsor_name,
        'tier_label', s.tier_label,
        'obligation', s.obligation,
        'pic_name', s.pic_name,
        'due_date', s.due_date,
        'status', s.status,
        'proof_url', s.proof_url,
        'note', s.note,
        'transaction_id', case when can_read_finance then s.transaction_id else null end,
        'has_linked_transaction', (s.transaction_id is not null),
        'transaction_note', case when can_read_finance then tx.note else null end,
        'transaction_amount', case when can_read_finance and tx.amount is not null then trim_scale(tx.amount)::text else null end,
        'transaction_status', case when can_read_finance then tx.status::text else null end,
        'transaction_day', case when can_read_finance then tx.day else null end,
        'updated_by', private.display_label(acc_prof.full_name, account.email),
        'updated_at', s.updated_at
      ) order by
        case s.status
          when 'BELUM' then 1
          when 'PROSES' then 2
          when 'SELESAI' then 3
        end,
        s.due_date nulls last,
        lower(s.sponsor_name),
        s.id
      )
      from ops_core.sponsor_deliverables s
      left join finance.transactions tx on tx.id = s.transaction_id and tx.workspace_id = s.workspace_id
      left join auth.users account on account.id = s.updated_by
      left join public.profiles acc_prof on acc_prof.id = s.updated_by
      where s.workspace_id = p_workspace
    ), '[]'::jsonb),
    'sponsor_incomes', case
      when can_read_finance then coalesce((
        select jsonb_agg(row_tx order by row_tx.day desc, row_tx.created_at desc, row_tx.id desc)
        from (
          select
            t.id,
            t.note,
            trim_scale(t.amount)::text as amount,
            t.day,
            t.status::text as status,
            c.name as category,
            t.created_at
          from finance.transactions t
          join finance.categories c on c.id = t.category_id
          where t.workspace_id = p_workspace
            and t.kind = 'INCOME'
            and t.status in ('PENDING', 'APPROVED')
          order by t.day desc, t.created_at desc, t.id desc
          limit 80
        ) row_tx
      ), '[]'::jsonb)
      else '[]'::jsonb
    end,
    'sub_events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id,
        'name', e.name,
        'event_date', e.event_date
      ) order by lower(e.name), e.id)
      from public.event_sub_events e
      where e.workspace_id = p_workspace
        and (
          full_scope
          or e.id = actor_row.actor_sub_event
        )
    ), '[]'::jsonb)
  );
end;
$$;

-- 8. Hak eksekusi RPC & helper private
revoke all on function
  private.display_label(text, text),
  private.validate_workspace_hierarchy(),
  private.position_rank(public.organization_position),
  private.effective_membership(uuid, uuid),
  private.accessible_workspaces_for(uuid),
  private.can_access_workspace(uuid),
  private.can_read_sub_event(uuid, uuid)
  from public, anon, authenticated;

grant execute on function
  private.can_access_workspace(uuid),
  private.can_read_sub_event(uuid, uuid)
  to authenticated;

revoke all on function
  public.profile_self(),
  public.profile_complete_setup(text, boolean),
  public.workspace_unit_create(uuid, text, public.org_unit_type),
  public.workspace_unit_rename(uuid, text),
  public.workspace_list_accessible(),
  public.workspace_context(uuid)
  from public, anon, authenticated;

grant execute on function
  public.profile_self(),
  public.profile_complete_setup(text, boolean),
  public.workspace_unit_create(uuid, text, public.org_unit_type),
  public.workspace_unit_rename(uuid, text),
  public.workspace_list_accessible(),
  public.workspace_context(uuid)
  to authenticated;
