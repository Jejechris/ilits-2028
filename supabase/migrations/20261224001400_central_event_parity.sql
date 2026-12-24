-- 1. Dukungan target tanggal acara (H-X Countdown) di sub-event
alter table public.event_sub_events
  add column if not exists event_date date;

-- 2. Perluas validasi URL docs_ops.resources untuk mendukung Canva Design Vault
alter table docs_ops.resources
  drop constraint if exists resources_url_check,
  add constraint resources_url_check
    check (url ~ '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/');

create or replace function public.docs_save(p_workspace uuid, p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_row record;
  target uuid := nullif(p_input->>'id', '')::uuid;
  action text := coalesce(nullif(p_input->>'action', ''), 'SAVE');
  sub_event uuid := nullif(p_input->>'sub_event_id', '')::uuid;
  requested_kind docs_ops.resource_kind;
  requested_title text := btrim(coalesce(p_input->>'title', ''));
  requested_external text := btrim(coalesce(p_input->>'external_id', ''));
  requested_url text := btrim(coalesce(p_input->>'url', ''));
  requested_range text := nullif(btrim(coalesce(p_input->>'sheet_range', '')), '');
  requested_note text := nullif(btrim(coalesce(p_input->>'note', '')), '');
  saved_id uuid;
begin
  select * into actor_row from docs_ops.require_member(p_workspace);
  if actor_row.actor_position not in ('KADIV', 'WAKADIV') then
    raise exception 'Hanya Kadiv atau Wakadiv yang dapat mengelola tautan dokumen.' using errcode = '42501';
  end if;

  if action = 'ARCHIVE' then
    if target is null then
      raise exception 'ID dokumen wajib diisi untuk pengarsipan.';
    end if;
    update docs_ops.resources
    set archived_at = statement_timestamp()
    where workspace_id = p_workspace and id = target and archived_at is null
    returning id into saved_id;
    if saved_id is null then
      raise exception 'Dokumen tidak ditemukan atau sudah diarsipkan.';
    end if;
    return saved_id;
  end if;

  if p_input->>'kind' not in ('DRIVE_FOLDER', 'SPREADSHEET', 'CANVA') then
    raise exception 'Jenis sumber harus DRIVE_FOLDER, SPREADSHEET, atau CANVA.';
  end if;
  requested_kind := (p_input->>'kind')::docs_ops.resource_kind;

  if char_length(requested_title) not between 1 and 120 then
    raise exception 'Judul dokumen harus antara 1 dan 120 karakter.';
  end if;
  if requested_external !~ '^[A-Za-z0-9_-]{10,200}$' then
    raise exception 'ID sumber eksternal tidak valid.';
  end if;
  if requested_url !~ '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/' then
    raise exception 'Tautan harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.';
  end if;

  if sub_event is not null and not exists (
    select 1 from public.event_sub_events item
    where item.workspace_id = p_workspace and item.id = sub_event
  ) then
    raise exception 'Sub-event tidak ditemukan di workspace ini.';
  end if;

  if target is null then
    insert into docs_ops.resources (
      workspace_id, sub_event_id, kind, title, external_id, url, sheet_range, note, created_by
    )
    values (
      p_workspace, sub_event, requested_kind, requested_title, requested_external,
      requested_url, requested_range, requested_note, auth.uid()
    )
    returning id into saved_id;
  else
    update docs_ops.resources
    set sub_event_id = sub_event,
        kind = requested_kind,
        title = requested_title,
        external_id = requested_external,
        url = requested_url,
        sheet_range = requested_range,
        note = requested_note
    where workspace_id = p_workspace and id = target and archived_at is null
    returning id into saved_id;
    if saved_id is null then
      raise exception 'Dokumen tidak ditemukan atau sudah diarsipkan.';
    end if;
  end if;

  return saved_id;
end;
$$;

-- 3. VIP / VVIP & Speaker Live Tracker (event_ops.vip_trackers)
create type event_ops.vip_status as enum (
  'NOT_ARRIVED',
  'OTW',
  'HOLDING_ROOM',
  'BACKSTAGE',
  'ON_STAGE',
  'DONE'
);

create table event_ops.vip_trackers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  sub_event_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  role text not null check (char_length(btrim(role)) between 1 and 120),
  lo_name text check (lo_name is null or char_length(btrim(lo_name)) <= 120),
  location text check (location is null or char_length(btrim(location)) <= 160),
  status event_ops.vip_status not null default 'NOT_ARRIVED',
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default statement_timestamp(),
  foreign key (workspace_id, sub_event_id) references public.event_sub_events (workspace_id, id)
);

create index event_vip_sub_event_idx on event_ops.vip_trackers (workspace_id, sub_event_id, updated_at desc);
alter table event_ops.vip_trackers enable row level security;

create function public.vip_list(p_workspace uuid, p_sub_event uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform event_ops.require_scope(p_workspace, p_sub_event);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', v.id,
      'name', v.name,
      'role', v.role,
      'lo_name', v.lo_name,
      'location', v.location,
      'status', v.status,
      'updated_by', split_part(account.email, '@', 1),
      'updated_at', v.updated_at
    ) order by v.updated_at desc, v.name)
    from event_ops.vip_trackers v
    left join auth.users account on account.id = v.updated_by
    where v.workspace_id = p_workspace and v.sub_event_id = p_sub_event
  ), '[]'::jsonb);
end;
$$;

create function public.vip_save(p_workspace uuid, p_sub_event uuid, p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_position public.organization_position := event_ops.require_scope(p_workspace, p_sub_event);
  target uuid := nullif(p_input->>'id', '')::uuid;
  next_status text := coalesce(nullif(p_input->>'status', ''), 'NOT_ARRIVED');
  saved_id uuid;
begin
  if next_status not in ('NOT_ARRIVED', 'OTW', 'HOLDING_ROOM', 'BACKSTAGE', 'ON_STAGE', 'DONE') then
    raise exception 'Status VIP tidak valid.';
  end if;

  if target is null then
    if actor_position not in ('KADIV', 'WAKADIV') then
      raise exception 'Hanya Kadiv atau Wakadiv yang dapat menambah tamu VIP.' using errcode = '42501';
    end if;
    insert into event_ops.vip_trackers (workspace_id, sub_event_id, name, role, lo_name, location, status, updated_by, updated_at)
    values (
      p_workspace,
      p_sub_event,
      btrim(p_input->>'name'),
      btrim(p_input->>'role'),
      nullif(btrim(coalesce(p_input->>'lo_name', '')), ''),
      nullif(btrim(coalesce(p_input->>'location', '')), ''),
      next_status::event_ops.vip_status,
      auth.uid(),
      statement_timestamp()
    )
    returning id into saved_id;
  else
    update event_ops.vip_trackers
    set status = next_status::event_ops.vip_status,
        location = coalesce(nullif(btrim(coalesce(p_input->>'location', '')), ''), location),
        updated_by = auth.uid(),
        updated_at = statement_timestamp()
    where workspace_id = p_workspace and sub_event_id = p_sub_event and id = target
    returning id into saved_id;
    if saved_id is null then
      raise exception 'Data VIP tidak ditemukan di sub-event ini.';
    end if;
  end if;

  return saved_id;
end;
$$;

revoke execute on function public.vip_list(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.vip_save(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.vip_list(uuid, uuid) to authenticated;
grant execute on function public.vip_save(uuid, uuid, jsonb) to authenticated;
