create schema docs_ops;
revoke all on schema docs_ops from public, anon, authenticated;

create type docs_ops.resource_kind as enum ('DRIVE_FOLDER', 'SPREADSHEET');

create table docs_ops.resources (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  sub_event_id uuid,
  kind docs_ops.resource_kind not null,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  external_id text not null check (external_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  url text not null check (url ~ '^https://(drive|docs)\.google\.com/'),
  sheet_range text check (sheet_range is null or char_length(btrim(sheet_range)) between 1 and 120),
  note text check (note is null or char_length(note) <= 500),
  archived_at timestamptz,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default statement_timestamp(),
  foreign key (workspace_id, sub_event_id) references public.event_sub_events (workspace_id, id)
);

create unique index docs_resources_unique_external_idx
  on docs_ops.resources (workspace_id, kind, external_id)
  where archived_at is null;

create index docs_resources_workspace_idx
  on docs_ops.resources (workspace_id, sub_event_id, kind, title, id);

alter table docs_ops.resources enable row level security;

create function docs_ops.require_member(p_workspace uuid)
returns table (actor_position public.organization_position, actor_sub_event uuid)
language plpgsql stable
set search_path = ''
as $$
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  return query
  select member.position, member.sub_event_id
  from public.workspace_members member
  where member.workspace_id = p_workspace
    and member.workspace_kind = 'ORGANISASI'
    and member.user_id = auth.uid();

  if not found then
    raise exception 'Workspace organisasi tidak tersedia.' using errcode = '42501';
  end if;
end;
$$;

create function public.docs_list(p_workspace uuid, p_sub_event uuid default null)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_row record;
begin
  select * into actor_row from docs_ops.require_member(p_workspace);

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', resource.id,
      'workspace_id', resource.workspace_id,
      'sub_event_id', resource.sub_event_id,
      'sub_event', sub_event.name,
      'kind', resource.kind,
      'title', resource.title,
      'external_id', resource.external_id,
      'url', resource.url,
      'sheet_range', resource.sheet_range,
      'note', resource.note,
      'created_at', resource.created_at
    ) order by resource.kind, lower(resource.title), resource.id)
    from docs_ops.resources resource
    left join public.event_sub_events sub_event on sub_event.id = resource.sub_event_id
    where resource.workspace_id = p_workspace
      and resource.archived_at is null
      and (p_sub_event is null or resource.sub_event_id = p_sub_event)
      and (
        actor_row.actor_position in ('KADIV', 'WAKADIV', 'STAFF_AHLI')
        or resource.sub_event_id is null
        or resource.sub_event_id = actor_row.actor_sub_event
      )
  ), '[]'::jsonb);
end;
$$;

create function public.docs_save(p_workspace uuid, p_input jsonb)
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

  if p_input->>'kind' not in ('DRIVE_FOLDER', 'SPREADSHEET') then
    raise exception 'Jenis sumber harus DRIVE_FOLDER atau SPREADSHEET.';
  end if;
  requested_kind := (p_input->>'kind')::docs_ops.resource_kind;

  if char_length(requested_title) not between 1 and 120 then
    raise exception 'Judul dokumen harus antara 1 dan 120 karakter.';
  end if;
  if requested_external !~ '^[A-Za-z0-9_-]{10,200}$' then
    raise exception 'ID Google Drive atau Sheets tidak valid.';
  end if;
  if requested_url !~ '^https://(drive|docs)\.google\.com/' then
    raise exception 'Tautan harus menggunakan domain drive.google.com atau docs.google.com.';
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

revoke execute on function public.docs_list(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.docs_save(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.docs_list(uuid, uuid) to authenticated;
grant execute on function public.docs_save(uuid, jsonb) to authenticated;
