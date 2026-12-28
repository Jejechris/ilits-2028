-- ============================================================================
-- Migrasi 24: Pengumuman Pusat Global (Seluruh Panitia) & Kerangka Request
--             Lintas Divisi (Approval Khusus Divisi Terkait)
--
-- 1. Helper akar organisasi (`private.org_root_for`, `private.user_org_roots`):
--    - Memetakan setiap workspace organisasi (`EXECUTIVE`, `DIVISION`,
--      `SUB_DIVISION`) ke workspace `EXECUTIVE` induknya sehingga pengumuman
--      pusat & request lintas divisi tetap terisolasi per organisasi.
-- 2. Pengumuman Pusat Global (`feed_ops.items.is_global` & `org_root_id`):
--    - Hanya PO atau BPH pada workspace `EXECUTIVE` yang dapat menerbitkan
--      pengumuman global (`is_global = true`).
--    - Seluruh panitia (termasuk Staff biasa di Sub-Divisi) dapat membaca dan
--      melakukan konfirmasi baca (`feed_acknowledge` / `feed_acknowledge_global`)
--      melalui menu `/workspace/announcements` maupun `/workspace/[id]/feed`.
-- 3. Kerangka Request Lintas Divisi (`requests_ops`):
--    - Semua anggota organisasi (`PO` s.d. `STAFF`) dapat mengajukan request ke
--      Divisi / Sub-Divisi mana pun di organisasi yang sama (mis. permintaan
--      logo/poster ke Kreatif, surat ke Kestari, dukungan acara, dll.).
--    - Approval (`APPROVE` / `REJECT`) dibatasi ketat HANYA untuk pimpinan
--      divisi/sub-divisi tujuan terkait (`KADIV`, `WAKADIV`, `KASUBDIV`,
--      `WAKASUBDIV` pada target unit, atau `KADIV`/`WAKADIV` divisi induk
--      jika target berupa Sub-Divisi; `PO`/`BPH` hanya menyetujui request yang
--      ditujukan ke workspace `EXECUTIVE`). Bahkan PO tidak dapat menyetujui
--      request atas nama Divisi Kreatif kecuali terdaftar langsung di Kreatif.
--    - Semua kolom Foreign Key memiliki B-tree index penuh (`unindexed_fk_count = 0`).
-- ============================================================================

-- 1. Helper Akar Organisasi & Keanggotaan Unit
create or replace function private.org_root_for(p_workspace uuid)
returns uuid
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_kind public.workspace_kind;
  v_unit_type public.org_unit_type;
  v_parent_id uuid;
  v_grandparent_id uuid;
begin
  if p_workspace is null then
    return null;
  end if;

  select w.kind, w.unit_type, w.parent_workspace_id
  into v_kind, v_unit_type, v_parent_id
  from public.workspaces w
  where w.id = p_workspace;

  if not found or v_kind <> 'ORGANISASI' then
    return null;
  end if;

  if v_unit_type = 'EXECUTIVE' or v_unit_type is null then
    return p_workspace;
  elsif v_unit_type = 'DIVISION' then
    return v_parent_id;
  elsif v_unit_type = 'SUB_DIVISION' and v_parent_id is not null then
    select p.parent_workspace_id
    into v_grandparent_id
    from public.workspaces p
    where p.id = v_parent_id;
    return v_grandparent_id;
  end if;

  return null;
end;
$$;

create or replace function private.user_org_roots(p_user uuid)
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select distinct root_id
  from (
    select private.org_root_for(m.workspace_id) as root_id
    from public.workspace_members m
    where m.user_id = p_user
      and m.workspace_kind = 'ORGANISASI'
  ) roots
  where root_id is not null;
$$;

create or replace function private.is_org_executive(p_org_root uuid, p_user uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select p_org_root is not null
    and p_user is not null
    and exists (
      select 1
      from public.workspace_members m
      join public.workspaces w on w.id = m.workspace_id
      where m.workspace_id = p_org_root
        and m.user_id = p_user
        and w.kind = 'ORGANISASI'
        and w.unit_type = 'EXECUTIVE'
        and m.position in ('PO', 'BPH')
    );
$$;

create or replace function private.can_approve_target_request(p_target_workspace uuid, p_user uuid)
returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_kind public.workspace_kind;
  v_unit_type public.org_unit_type;
  v_parent_id uuid;
begin
  if p_target_workspace is null or p_user is null then
    return false;
  end if;

  select w.kind, w.unit_type, w.parent_workspace_id
  into v_kind, v_unit_type, v_parent_id
  from public.workspaces w
  where w.id = p_target_workspace;

  if not found or v_kind <> 'ORGANISASI' then
    return false;
  end if;

  -- Jika target adalah workspace EXECUTIVE, persetujuan oleh PO/BPH langsung di EXECUTIVE
  if v_unit_type = 'EXECUTIVE' or v_unit_type is null then
    return exists (
      select 1
      from public.workspace_members m
      where m.workspace_id = p_target_workspace
        and m.user_id = p_user
        and m.position in ('PO', 'BPH')
    );
  end if;

  -- Jika target adalah DIVISION, persetujuan HANYA oleh pimpinan langsung di divisi tersebut
  if v_unit_type = 'DIVISION' then
    return exists (
      select 1
      from public.workspace_members m
      where m.workspace_id = p_target_workspace
        and m.user_id = p_user
        and m.position in ('KADIV', 'WAKADIV', 'KASUBDIV', 'WAKASUBDIV')
    );
  end if;

  -- Jika target adalah SUB_DIVISION, persetujuan oleh pimpinan langsung sub-divisi ATAU Kadiv/Wakadiv divisi induknya
  return exists (
    select 1
    from public.workspace_members m
    where m.workspace_id = p_target_workspace
      and m.user_id = p_user
      and m.position in ('KADIV', 'WAKADIV', 'KASUBDIV', 'WAKASUBDIV')
  ) or (
    v_parent_id is not null and exists (
      select 1
      from public.workspace_members pm
      where pm.workspace_id = v_parent_id
        and pm.user_id = p_user
        and pm.position in ('KADIV', 'WAKADIV')
    )
  );
end;
$$;

create or replace function private.can_work_target_request(p_target_workspace uuid, p_user uuid)
returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_unit_type public.org_unit_type;
  v_parent_id uuid;
begin
  if private.can_approve_target_request(p_target_workspace, p_user) then
    return true;
  end if;

  select w.unit_type, w.parent_workspace_id
  into v_unit_type, v_parent_id
  from public.workspaces w
  where w.id = p_target_workspace and w.kind = 'ORGANISASI';

  if not found then
    return false;
  end if;

  return exists (
    select 1
    from public.workspace_members m
    where m.workspace_id = p_target_workspace
      and m.user_id = p_user
      and m.position = 'STAFF_AHLI'
  ) or (
    v_unit_type = 'SUB_DIVISION'
    and v_parent_id is not null
    and exists (
      select 1
      from public.workspace_members pm
      where pm.workspace_id = v_parent_id
        and pm.user_id = p_user
        and pm.position = 'STAFF_AHLI'
    )
  );
end;
$$;

create or replace function private.is_target_unit_member(p_target_workspace uuid, p_user uuid)
returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_unit_type public.org_unit_type;
  v_parent_id uuid;
begin
  if p_target_workspace is null or p_user is null then
    return false;
  end if;

  select w.unit_type, w.parent_workspace_id
  into v_unit_type, v_parent_id
  from public.workspaces w
  where w.id = p_target_workspace and w.kind = 'ORGANISASI';

  if not found then
    return false;
  end if;

  return exists (
    select 1
    from public.workspace_members m
    where m.workspace_id = p_target_workspace
      and m.user_id = p_user
  ) or (
    v_unit_type = 'SUB_DIVISION'
    and v_parent_id is not null
    and exists (
      select 1
      from public.workspace_members pm
      where pm.workspace_id = v_parent_id
        and pm.user_id = p_user
        and pm.position in ('KADIV', 'WAKADIV', 'STAFF_AHLI')
    )
  );
end;
$$;

-- ============================================================================
-- 2. PENGUMUMAN PUSAT GLOBAL (`feed_ops.items`)
-- ============================================================================

alter table feed_ops.items
  add column if not exists is_global boolean not null default false,
  add column if not exists org_root_id uuid references public.workspaces(id) on delete cascade;

update feed_ops.items
set org_root_id = private.org_root_for(workspace_id)
where org_root_id is null;

create index if not exists idx_feed_items_org_root_id
  on feed_ops.items (org_root_id, created_at desc, id desc);

alter table feed_ops.items
  drop constraint if exists feed_items_global_no_sub_event;

alter table feed_ops.items
  add constraint feed_items_global_no_sub_event
  check (not is_global or sub_event_id is null);

create or replace function public.feed_list(p_workspace uuid, p_sub_event uuid default null, p_limit integer default 30)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_row record;
  v_org_root uuid := private.org_root_for(p_workspace);
  safe_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
begin
  select * into actor_row from feed_ops.require_member(p_workspace);

  return coalesce((
    select jsonb_agg(item_row order by item_row.created_at desc, item_row.id desc)
    from (
      select
        item.id,
        item.workspace_id,
        ws.name as workspace_name,
        ws.unit_type,
        item.is_global,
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
      join public.workspaces ws on ws.id = item.workspace_id
      join auth.users author on author.id = item.author_id
      left join public.profiles author_prof on author_prof.id = item.author_id
      left join public.event_sub_events sub_event on sub_event.id = item.sub_event_id
      where (
        item.workspace_id = p_workspace
        and (p_sub_event is null or item.sub_event_id = p_sub_event)
        and (
          private.has_full_event_scope(actor_row.actor_position)
          or item.sub_event_id is null
          or item.sub_event_id = actor_row.actor_sub_event
        )
      ) or (
        p_sub_event is null
        and item.is_global = true
        and v_org_root is not null
        and item.org_root_id = v_org_root
      )
      order by item.created_at desc, item.id desc
      limit safe_limit
    ) as item_row
  ), '[]'::jsonb);
end;
$$;

create or replace function public.feed_create(p_workspace uuid, p_input jsonb, p_request uuid)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_row record;
  existing feed_ops.requests;
  sub_event uuid := nullif(p_input->>'sub_event_id', '')::uuid;
  requested_kind feed_ops.item_kind;
  requested_title text := btrim(coalesce(p_input->>'title', ''));
  requested_body text := btrim(coalesce(p_input->>'body', ''));
  requested_global boolean := coalesce(lower(btrim(coalesce(p_input->>'is_global', 'false'))) = 'true', false);
  v_org_root uuid := private.org_root_for(p_workspace);
  created_id uuid;
begin
  select * into actor_row from feed_ops.require_member(p_workspace);
  if not private.has_full_event_scope(actor_row.actor_position) then
    raise exception 'Hanya jabatan Staff Ahli ke atas yang dapat menerbitkan pengumuman.' using errcode = '42501';
  end if;
  if p_request is null then
    raise exception 'ID permintaan wajib diisi.';
  end if;

  if requested_global then
    if v_org_root is null or not private.is_org_executive(v_org_root, auth.uid()) then
      raise exception 'Hanya PO atau BPH yang dapat menerbitkan pengumuman pusat untuk seluruh panitia.' using errcode = '42501';
    end if;
    if sub_event is not null then
      raise exception 'Pengumuman pusat berlaku untuk seluruh panitia dan tidak boleh dikunci ke satu sub-event.';
    end if;
  end if;

  select * into existing
  from feed_ops.requests req
  where req.workspace_id = p_workspace and req.actor_id = auth.uid() and req.request_id = p_request;

  if found then
    if existing.input is distinct from p_input then
      raise exception 'ID permintaan sudah dipakai dengan isi berbeda.';
    end if;
    return existing.result;
  end if;

  if p_input->>'kind' not in ('STATUS_UPDATE', 'DELAY_ALERT', 'WEATHER_PLAN_B', 'POS_CHECKIN', 'ANNOUNCEMENT') then
    raise exception 'Jenis pengumuman tidak valid.';
  end if;
  requested_kind := (p_input->>'kind')::feed_ops.item_kind;

  if char_length(requested_title) not between 1 and 120 then
    raise exception 'Judul pengumuman harus antara 1 dan 120 karakter.';
  end if;
  if char_length(requested_body) not between 1 and 2000 then
    raise exception 'Isi pengumuman harus antara 1 dan 2000 karakter.';
  end if;

  if sub_event is not null and not exists (
    select 1 from public.event_sub_events item
    where item.workspace_id = p_workspace and item.id = sub_event
  ) then
    raise exception 'Sub-event tidak ditemukan di workspace ini.';
  end if;

  insert into feed_ops.items (workspace_id, sub_event_id, kind, title, body, author_id, is_global, org_root_id)
  values (p_workspace, sub_event, requested_kind, requested_title, requested_body, auth.uid(), requested_global, v_org_root)
  returning id into created_id;

  insert into feed_ops.requests (workspace_id, actor_id, request_id, input, result)
  values (p_workspace, auth.uid(), p_request, p_input, created_id);

  return created_id;
end;
$$;

create or replace function public.feed_acknowledge(p_workspace uuid, p_item uuid, p_pos_label text default null)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_row record;
  v_org_root uuid := private.org_root_for(p_workspace);
  v_item_workspace uuid;
  clean_label text := nullif(btrim(coalesce(p_pos_label, '')), '');
  saved feed_ops.acknowledgements;
begin
  select * into actor_row from feed_ops.require_member(p_workspace);

  if p_item is null then
    raise exception 'ID pengumuman wajib diisi.';
  end if;
  if clean_label is not null and char_length(clean_label) > 80 then
    raise exception 'Nama pos atau unit maksimal 80 karakter.';
  end if;

  select item.workspace_id into v_item_workspace
  from feed_ops.items item
  where item.id = p_item
    and (
      (
        item.workspace_id = p_workspace
        and (
          private.has_full_event_scope(actor_row.actor_position)
          or item.sub_event_id is null
          or item.sub_event_id = actor_row.actor_sub_event
        )
      ) or (
        item.is_global = true
        and v_org_root is not null
        and item.org_root_id = v_org_root
      )
    );

  if not found then
    raise exception 'Pengumuman tidak ditemukan dalam cakupan akses Anda.' using errcode = '42501';
  end if;

  insert into feed_ops.acknowledgements (feed_item_id, workspace_id, user_id, pos_label, acknowledged_at)
  values (p_item, v_item_workspace, auth.uid(), clean_label, statement_timestamp())
  on conflict (feed_item_id, user_id)
  do update set
    pos_label = excluded.pos_label,
    acknowledged_at = statement_timestamp()
  returning * into saved;

  return jsonb_build_object(
    'feed_item_id', saved.feed_item_id,
    'user_id', saved.user_id,
    'pos_label', saved.pos_label,
    'acknowledged_at', saved.acknowledged_at
  );
end;
$$;

create or replace function public.feed_acknowledge_global(p_item uuid, p_pos_label text default null)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  v_item_workspace uuid;
  clean_label text := nullif(btrim(coalesce(p_pos_label, '')), '');
  saved feed_ops.acknowledgements;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;
  if p_item is null then
    raise exception 'ID pengumuman wajib diisi.';
  end if;
  if clean_label is not null and char_length(clean_label) > 80 then
    raise exception 'Nama pos atau unit maksimal 80 karakter.';
  end if;

  select item.workspace_id into v_item_workspace
  from feed_ops.items item
  where item.id = p_item
    and (
      (
        item.is_global = true
        and item.org_root_id in (select private.user_org_roots(actor_id))
      ) or exists (
        select 1
        from private.accessible_workspaces_for(actor_id) aw
        where aw.kind = 'ORGANISASI'
          and aw.workspace_id = item.workspace_id
          and (
            private.has_full_event_scope(aw.position)
            or item.sub_event_id is null
            or item.sub_event_id = aw.sub_event_id
          )
      )
    );

  if not found then
    raise exception 'Pengumuman tidak ditemukan dalam cakupan akses Anda.' using errcode = '42501';
  end if;

  insert into feed_ops.acknowledgements (feed_item_id, workspace_id, user_id, pos_label, acknowledged_at)
  values (p_item, v_item_workspace, actor_id, clean_label, statement_timestamp())
  on conflict (feed_item_id, user_id)
  do update set
    pos_label = excluded.pos_label,
    acknowledged_at = statement_timestamp()
  returning * into saved;

  return jsonb_build_object(
    'feed_item_id', saved.feed_item_id,
    'user_id', saved.user_id,
    'pos_label', saved.pos_label,
    'acknowledged_at', saved.acknowledged_at
  );
end;
$$;

create or replace function public.feed_global_list(p_limit integer default 50)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  safe_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'can_post_global', exists (
      select 1
      from public.workspace_members m
      join public.workspaces w on w.id = m.workspace_id
      where m.user_id = actor_id
        and w.kind = 'ORGANISASI'
        and w.unit_type = 'EXECUTIVE'
        and m.position in ('PO', 'BPH')
    ),
    'executive_workspaces', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', w.id,
        'name', w.name
      ) order by lower(w.name), w.id)
      from public.workspace_members m
      join public.workspaces w on w.id = m.workspace_id
      where m.user_id = actor_id
        and w.kind = 'ORGANISASI'
        and w.unit_type = 'EXECUTIVE'
        and m.position in ('PO', 'BPH')
    ), '[]'::jsonb),
    'postable_workspaces', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', aw.workspace_id,
        'name', aw.name,
        'unit_type', aw.unit_type,
        'position', aw.position
      ) order by
        case aw.unit_type when 'EXECUTIVE' then 1 when 'DIVISION' then 2 when 'SUB_DIVISION' then 3 else 4 end,
        lower(aw.name),
        aw.workspace_id
      )
      from private.accessible_workspaces_for(actor_id) aw
      where aw.kind = 'ORGANISASI'
        and private.has_full_event_scope(aw.position)
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(item_row order by item_row.created_at desc, item_row.id desc)
      from (
        select
          item.id,
          item.workspace_id,
          ws.name as workspace_name,
          ws.unit_type,
          item.is_global,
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
        join public.workspaces ws on ws.id = item.workspace_id
        join auth.users author on author.id = item.author_id
        left join public.profiles author_prof on author_prof.id = item.author_id
        left join public.event_sub_events sub_event on sub_event.id = item.sub_event_id
        where (
          item.is_global = true
          and item.org_root_id in (select private.user_org_roots(actor_id))
        ) or (
          item.is_global = false
          and exists (
            select 1
            from private.accessible_workspaces_for(actor_id) aw
            where aw.kind = 'ORGANISASI'
              and aw.workspace_id = item.workspace_id
              and (
                private.has_full_event_scope(aw.position)
                or item.sub_event_id is null
                or item.sub_event_id = aw.sub_event_id
              )
          )
        )
        order by item.created_at desc, item.id desc
        limit safe_limit
      ) as item_row
    ), '[]'::jsonb)
  );
end;
$$;

-- ============================================================================
-- 3. KERANGKA REQUEST LINTAS DIVISI (`requests_ops`)
-- ============================================================================

create schema if not exists requests_ops;
revoke all on schema requests_ops from public, anon, authenticated;

do $$
begin
  if not exists (
    select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'requests_ops' and t.typname = 'request_status'
  ) then
    create type requests_ops.request_status as enum (
      'PENDING',
      'APPROVED',
      'IN_PROGRESS',
      'COMPLETED',
      'REJECTED',
      'CANCELLED'
    );
  end if;

  if not exists (
    select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'requests_ops' and t.typname = 'request_priority'
  ) then
    create type requests_ops.request_priority as enum (
      'LOW',
      'NORMAL',
      'HIGH',
      'URGENT'
    );
  end if;
end;
$$;

create table if not exists requests_ops.service_requests (
  id uuid primary key default gen_random_uuid(),
  org_root_id uuid not null references public.workspaces(id) on delete cascade,
  source_workspace_id uuid references public.workspaces(id) on delete set null,
  target_workspace_id uuid not null references public.workspaces(id) on delete cascade,
  requester_id uuid not null references public.profiles(id) on delete restrict,
  category text not null check (
    category in ('DESAIN', 'PUBLIKASI', 'SURAT', 'LOGISTIK', 'DANUS', 'ACARA', 'IT', 'LAINNYA')
  ),
  priority requests_ops.request_priority not null default 'NORMAL',
  title text not null check (char_length(btrim(title)) between 3 and 140),
  description text not null check (char_length(btrim(description)) between 5 and 3000),
  due_date date,
  brief_url text check (
    brief_url is null
    or (
      char_length(brief_url) <= 500
      and brief_url ~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
    )
  ),
  deliverable_url text check (
    deliverable_url is null
    or (
      char_length(deliverable_url) <= 500
      and deliverable_url ~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
    )
  ),
  status requests_ops.request_status not null default 'PENDING',
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  decision_note text check (decision_note is null or char_length(btrim(decision_note)) <= 500),
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp()
);

create index if not exists idx_service_requests_org_root_id
  on requests_ops.service_requests (org_root_id, created_at desc, id desc);
create index if not exists idx_service_requests_source_workspace_id
  on requests_ops.service_requests (source_workspace_id);
create index if not exists idx_service_requests_target_workspace_id
  on requests_ops.service_requests (target_workspace_id, status, created_at desc);
create index if not exists idx_service_requests_requester_id
  on requests_ops.service_requests (requester_id, created_at desc);
create index if not exists idx_service_requests_decided_by
  on requests_ops.service_requests (decided_by);

create table if not exists requests_ops.request_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references requests_ops.service_requests(id) on delete cascade,
  actor_id uuid not null references public.profiles(id) on delete restrict,
  event_type text not null check (
    event_type in ('CREATED', 'APPROVED', 'REJECTED', 'STARTED', 'COMPLETED', 'CANCELLED', 'COMMENT')
  ),
  note text check (note is null or char_length(btrim(note)) <= 1000),
  created_at timestamptz not null default statement_timestamp()
);

create index if not exists idx_request_events_request_id
  on requests_ops.request_events (request_id, created_at asc, id asc);
create index if not exists idx_request_events_actor_id
  on requests_ops.request_events (actor_id);

alter table requests_ops.service_requests enable row level security;
alter table requests_ops.request_events enable row level security;

-- Direktori unit organisasi (hanya nama & struktur hierarki, tanpa data rahasia)
-- agar setiap anggota (termasuk Staff) dapat memilih divisi/sub-divisi tujuan request.
create or replace function public.org_directory_units()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', w.id,
      'name', w.name,
      'unit_type', w.unit_type,
      'parent_workspace_id', w.parent_workspace_id,
      'parent_name', pw.name,
      'org_root_id', private.org_root_for(w.id),
      'is_member', private.is_target_unit_member(w.id, actor_id),
      'can_approve', private.can_approve_target_request(w.id, actor_id)
    ) order by
      case w.unit_type when 'EXECUTIVE' then 1 when 'DIVISION' then 2 when 'SUB_DIVISION' then 3 else 4 end,
      coalesce(lower(pw.name), ''),
      lower(w.name),
      w.id
    )
    from public.workspaces w
    left join public.workspaces pw on pw.id = w.parent_workspace_id
    where w.kind = 'ORGANISASI'
      and private.org_root_for(w.id) in (select private.user_org_roots(actor_id))
  ), '[]'::jsonb);
end;
$$;

create or replace function public.service_requests_list(
  p_scope text default 'all',
  p_status text default null,
  p_target_workspace uuid default null
)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  v_scope text := lower(btrim(coalesce(p_scope, 'all')));
  v_status text := nullif(upper(btrim(coalesce(p_status, ''))), '');
  v_is_exec boolean;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  if v_scope not in ('all', 'mine', 'inbox') then
    raise exception 'Scope request tidak valid.';
  end if;

  if v_status is not null and v_status not in ('PENDING', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'CANCELLED') then
    raise exception 'Filter status request tidak valid.';
  end if;

  v_is_exec := exists (
    select 1
    from public.workspace_members m
    join public.workspaces w on w.id = m.workspace_id
    where m.user_id = actor_id
      and w.kind = 'ORGANISASI'
      and w.unit_type = 'EXECUTIVE'
      and m.position in ('PO', 'BPH')
  );

  return jsonb_build_object(
    'is_executive', v_is_exec,
    'units', public.org_directory_units(),
    'my_workspaces', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', aw.workspace_id,
        'name', aw.name,
        'unit_type', aw.unit_type,
        'position', aw.position
      ) order by
        case aw.unit_type when 'EXECUTIVE' then 1 when 'DIVISION' then 2 when 'SUB_DIVISION' then 3 else 4 end,
        lower(aw.name),
        aw.workspace_id
      )
      from private.accessible_workspaces_for(actor_id) aw
      where aw.kind = 'ORGANISASI'
    ), '[]'::jsonb),
    'counts', jsonb_build_object(
      'mine', (
        select count(*)::integer
        from requests_ops.service_requests r
        where r.requester_id = actor_id
          and r.org_root_id in (select private.user_org_roots(actor_id))
      ),
      'mine_active', (
        select count(*)::integer
        from requests_ops.service_requests r
        where r.requester_id = actor_id
          and r.status in ('PENDING', 'APPROVED', 'IN_PROGRESS')
          and r.org_root_id in (select private.user_org_roots(actor_id))
      ),
      'inbox', (
        select count(*)::integer
        from requests_ops.service_requests r
        where r.org_root_id in (select private.user_org_roots(actor_id))
          and private.is_target_unit_member(r.target_workspace_id, actor_id)
      ),
      'inbox_pending', (
        select count(*)::integer
        from requests_ops.service_requests r
        where r.org_root_id in (select private.user_org_roots(actor_id))
          and r.status = 'PENDING'
          and private.can_approve_target_request(r.target_workspace_id, actor_id)
      ),
      'all_org', (
        select count(*)::integer
        from requests_ops.service_requests r
        where r.org_root_id in (select private.user_org_roots(actor_id))
          and (
            private.is_org_executive(r.org_root_id, actor_id)
            or r.requester_id = actor_id
            or private.is_target_unit_member(r.target_workspace_id, actor_id)
          )
      )
    ),
    'requests', coalesce((
      select jsonb_agg(req_row order by req_row.updated_at desc, req_row.created_at desc, req_row.id desc)
      from (
        select
          r.id,
          r.org_root_id,
          r.source_workspace_id,
          src.name as source_name,
          r.target_workspace_id,
          tgt.name as target_name,
          tgt.unit_type as target_unit_type,
          r.requester_id,
          private.display_label(req_prof.full_name, req_user.email) as requester_name,
          split_part(lower(req_user.email), '@', 1) as requester_username,
          r.category,
          r.priority,
          r.title,
          r.description,
          r.due_date,
          r.brief_url,
          r.deliverable_url,
          r.status,
          r.decided_by,
          case
            when r.decided_by is not null then private.display_label(dec_prof.full_name, dec_user.email)
            else null
          end as decided_by_name,
          r.decided_at,
          r.decision_note,
          r.created_at,
          r.updated_at,
          (r.status = 'PENDING' and private.can_approve_target_request(r.target_workspace_id, actor_id)) as can_approve,
          (r.status in ('APPROVED', 'IN_PROGRESS') and private.can_work_target_request(r.target_workspace_id, actor_id)) as can_work,
          (r.status = 'PENDING' and r.requester_id = actor_id) as can_cancel,
          (
            r.requester_id = actor_id
            or private.is_target_unit_member(r.target_workspace_id, actor_id)
            or private.is_org_executive(r.org_root_id, actor_id)
          ) as can_comment,
          coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', ev.id,
              'event_type', ev.event_type,
              'note', ev.note,
              'actor_name', private.display_label(ev_prof.full_name, ev_user.email),
              'created_at', ev.created_at
            ) order by ev.created_at asc, ev.id asc)
            from requests_ops.request_events ev
            join auth.users ev_user on ev_user.id = ev.actor_id
            left join public.profiles ev_prof on ev_prof.id = ev.actor_id
            where ev.request_id = r.id
          ), '[]'::jsonb) as events
        from requests_ops.service_requests r
        join public.workspaces tgt on tgt.id = r.target_workspace_id
        left join public.workspaces src on src.id = r.source_workspace_id
        join auth.users req_user on req_user.id = r.requester_id
        left join public.profiles req_prof on req_prof.id = r.requester_id
        left join auth.users dec_user on dec_user.id = r.decided_by
        left join public.profiles dec_prof on dec_prof.id = r.decided_by
        where r.org_root_id in (select private.user_org_roots(actor_id))
          and (v_status is null or r.status::text = v_status)
          and (p_target_workspace is null or r.target_workspace_id = p_target_workspace)
          and (
            (v_scope = 'mine' and r.requester_id = actor_id)
            or (v_scope = 'inbox' and private.is_target_unit_member(r.target_workspace_id, actor_id))
            or (
              v_scope = 'all'
              and (
                private.is_org_executive(r.org_root_id, actor_id)
                or r.requester_id = actor_id
                or private.is_target_unit_member(r.target_workspace_id, actor_id)
              )
            )
          )
        order by r.updated_at desc, r.created_at desc, r.id desc
        limit 80
      ) as req_row
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.service_request_create(p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  v_target_ws uuid;
  v_source_ws uuid;
  v_org_root uuid;
  v_category text := upper(btrim(coalesce(p_input->>'category', 'LAINNYA')));
  v_priority_text text := upper(btrim(coalesce(p_input->>'priority', 'NORMAL')));
  v_priority requests_ops.request_priority;
  v_title text := btrim(coalesce(p_input->>'title', ''));
  v_desc text := btrim(coalesce(p_input->>'description', ''));
  v_due_text text := nullif(btrim(coalesce(p_input->>'due_date', '')), '');
  v_due_date date := null;
  v_brief_url text := nullif(btrim(coalesce(p_input->>'brief_url', '')), '');
  v_created_id uuid;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  if p_input is null or jsonb_typeof(p_input) <> 'object' then
    raise exception 'Format permintaan tidak valid.';
  end if;

  begin
    v_target_ws := nullif(btrim(coalesce(p_input->>'target_workspace_id', '')), '')::uuid;
  exception when invalid_text_representation then
    raise exception 'Divisi atau Sub-Divisi tujuan tidak valid.';
  end;

  if v_target_ws is null then
    raise exception 'Pilih Divisi atau Sub-Divisi tujuan request.';
  end if;

  v_org_root := private.org_root_for(v_target_ws);
  if v_org_root is null or v_org_root not in (select private.user_org_roots(actor_id)) then
    raise exception 'Unit tujuan tidak berada di dalam organisasi Anda.' using errcode = '42501';
  end if;

  if nullif(btrim(coalesce(p_input->>'source_workspace_id', '')), '') is not null then
    begin
      v_source_ws := btrim(p_input->>'source_workspace_id')::uuid;
    exception when invalid_text_representation then
      raise exception 'Unit asal request tidak valid.';
    end;

    if not exists (
      select 1
      from private.accessible_workspaces_for(actor_id) aw
      where aw.workspace_id = v_source_ws
        and aw.kind = 'ORGANISASI'
        and private.org_root_for(aw.workspace_id) = v_org_root
    ) then
      raise exception 'Unit asal tidak tersedia dalam cakupan Anda.' using errcode = '42501';
    end if;
  else
    -- Otomatis isi unit asal dari keanggotaan langsung pertama user pada organisasi yang sama
    select m.workspace_id into v_source_ws
    from public.workspace_members m
    where m.user_id = actor_id
      and m.workspace_kind = 'ORGANISASI'
      and private.org_root_for(m.workspace_id) = v_org_root
    order by private.position_rank(m.position) asc, m.workspace_id asc
    limit 1;
  end if;

  if v_category not in ('DESAIN', 'PUBLIKASI', 'SURAT', 'LOGISTIK', 'DANUS', 'ACARA', 'IT', 'LAINNYA') then
    raise exception 'Kategori request tidak valid.';
  end if;

  if v_priority_text not in ('LOW', 'NORMAL', 'HIGH', 'URGENT') then
    raise exception 'Prioritas request tidak valid.';
  end if;
  v_priority := v_priority_text::requests_ops.request_priority;

  if char_length(v_title) not between 3 and 140 then
    raise exception 'Judul request harus antara 3 dan 140 karakter.';
  end if;

  if char_length(v_desc) not between 5 and 3000 then
    raise exception 'Deskripsi kebutuhan harus antara 5 dan 3000 karakter.';
  end if;

  if v_due_text is not null then
    if v_due_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception 'Format tenggat waktu harus YYYY-MM-DD.';
    end if;
    v_due_date := v_due_text::date;
  end if;

  if v_brief_url is not null and (
    char_length(v_brief_url) > 500
    or v_brief_url !~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
  ) then
    raise exception 'Tautan brief/referensi harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.';
  end if;

  insert into requests_ops.service_requests (
    org_root_id,
    source_workspace_id,
    target_workspace_id,
    requester_id,
    category,
    priority,
    title,
    description,
    due_date,
    brief_url
  ) values (
    v_org_root,
    v_source_ws,
    v_target_ws,
    actor_id,
    v_category,
    v_priority,
    v_title,
    v_desc,
    v_due_date,
    v_brief_url
  )
  returning id into v_created_id;

  insert into requests_ops.request_events (request_id, actor_id, event_type, note)
  values (v_created_id, actor_id, 'CREATED', null);

  return v_created_id;
end;
$$;

create or replace function public.service_request_transition(
  p_request_id uuid,
  p_action text,
  p_note text default null,
  p_deliverable_url text default null
)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  v_action text := upper(btrim(coalesce(p_action, '')));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_deliverable text := nullif(btrim(coalesce(p_deliverable_url, '')), '');
  req requests_ops.service_requests;
  v_next_status requests_ops.request_status;
  v_event_type text;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  if p_request_id is null then
    raise exception 'ID request wajib diisi.';
  end if;

  if v_action not in ('APPROVE', 'REJECT', 'START', 'COMPLETE', 'CANCEL', 'COMMENT') then
    raise exception 'Aksi transisi request tidak valid.';
  end if;

  if v_note is not null and char_length(v_note) > 1000 then
    raise exception 'Catatan maksimal 1000 karakter.';
  end if;

  if v_deliverable is not null and (
    char_length(v_deliverable) > 500
    or v_deliverable !~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
  ) then
    raise exception 'Tautan hasil kerja harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 2029));

  select * into req
  from requests_ops.service_requests
  where id = p_request_id;

  if not found or req.org_root_id not in (select private.user_org_roots(actor_id)) then
    raise exception 'Request tidak ditemukan.' using errcode = '42501';
  end if;

  if v_action = 'APPROVE' then
    if not private.can_approve_target_request(req.target_workspace_id, actor_id) then
      raise exception 'Hanya pimpinan divisi atau sub-divisi tujuan terkait yang dapat menyetujui request ini.' using errcode = '42501';
    end if;
    if req.status <> 'PENDING' then
      raise exception 'Hanya request berstatus Menunggu yang dapat disetujui.';
    end if;
    v_next_status := 'APPROVED';
    v_event_type := 'APPROVED';

    update requests_ops.service_requests
    set status = v_next_status,
        decided_by = actor_id,
        decided_at = statement_timestamp(),
        decision_note = left(v_note, 500),
        updated_at = statement_timestamp()
    where id = req.id;

  elsif v_action = 'REJECT' then
    if not private.can_approve_target_request(req.target_workspace_id, actor_id) then
      raise exception 'Hanya pimpinan divisi atau sub-divisi tujuan terkait yang dapat menolak request ini.' using errcode = '42501';
    end if;
    if req.status <> 'PENDING' then
      raise exception 'Hanya request berstatus Menunggu yang dapat ditolak.';
    end if;
    if v_note is null then
      raise exception 'Alasan penolakan wajib diisi.';
    end if;
    v_next_status := 'REJECTED';
    v_event_type := 'REJECTED';

    update requests_ops.service_requests
    set status = v_next_status,
        decided_by = actor_id,
        decided_at = statement_timestamp(),
        decision_note = left(v_note, 500),
        updated_at = statement_timestamp()
    where id = req.id;

  elsif v_action = 'START' then
    if not private.can_work_target_request(req.target_workspace_id, actor_id) then
      raise exception 'Hanya anggota divisi tujuan (Staff Ahli ke atas) yang dapat memproses request ini.' using errcode = '42501';
    end if;
    if req.status <> 'APPROVED' then
      raise exception 'Request harus disetujui terlebih dahulu sebelum mulai dikerjakan.';
    end if;
    v_next_status := 'IN_PROGRESS';
    v_event_type := 'STARTED';

    update requests_ops.service_requests
    set status = v_next_status,
        updated_at = statement_timestamp()
    where id = req.id;

  elsif v_action = 'COMPLETE' then
    if not private.can_work_target_request(req.target_workspace_id, actor_id) then
      raise exception 'Hanya anggota divisi tujuan (Staff Ahli ke atas) yang dapat menyelesaikan request ini.' using errcode = '42501';
    end if;
    if req.status not in ('APPROVED', 'IN_PROGRESS') then
      raise exception 'Hanya request yang sudah disetujui atau sedang dikerjakan yang dapat diselesaikan.';
    end if;
    v_next_status := 'COMPLETED';
    v_event_type := 'COMPLETED';

    update requests_ops.service_requests
    set status = v_next_status,
        deliverable_url = coalesce(v_deliverable, deliverable_url),
        updated_at = statement_timestamp()
    where id = req.id;

  elsif v_action = 'CANCEL' then
    if req.requester_id <> actor_id then
      raise exception 'Hanya pemohon asli yang dapat membatalkan request ini.' using errcode = '42501';
    end if;
    if req.status <> 'PENDING' then
      raise exception 'Request yang sudah diproses tidak dapat dibatalkan.';
    end if;
    v_next_status := 'CANCELLED';
    v_event_type := 'CANCELLED';

    update requests_ops.service_requests
    set status = v_next_status,
        updated_at = statement_timestamp()
    where id = req.id;

  else
    -- COMMENT
    if v_note is null then
      raise exception 'Isi komentar tidak boleh kosong.';
    end if;
    if not (
      req.requester_id = actor_id
      or private.is_target_unit_member(req.target_workspace_id, actor_id)
      or private.is_org_executive(req.org_root_id, actor_id)
    ) then
      raise exception 'Anda tidak memiliki akses ke diskusi request ini.' using errcode = '42501';
    end if;
    v_next_status := req.status;
    v_event_type := 'COMMENT';

    update requests_ops.service_requests
    set updated_at = statement_timestamp()
    where id = req.id;
  end if;

  insert into requests_ops.request_events (request_id, actor_id, event_type, note)
  values (req.id, actor_id, v_event_type, v_note);

  return v_next_status::text;
end;
$$;

-- ============================================================================
-- 4. PERKAYA `public.workspace_list_accessible()` DENGAN SOROTAN LANGSUNG
--    (Pengumuman Pusat Terbaru & Antrean Request Lintas Divisi — 1 Round-Trip)
-- ============================================================================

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
    'highlights', jsonb_build_object(
      'latest_global_announcement', (
        select jsonb_build_object(
          'id', item.id,
          'title', item.title,
          'kind', item.kind,
          'author', private.display_label(author_prof.full_name, author.email),
          'created_at', item.created_at,
          'ack_count', (select count(*)::integer from feed_ops.acknowledgements a where a.feed_item_id = item.id),
          'acknowledged_by_me', exists (
            select 1 from feed_ops.acknowledgements a
            where a.feed_item_id = item.id and a.user_id = actor_id
          )
        )
        from feed_ops.items item
        join auth.users author on author.id = item.author_id
        left join public.profiles author_prof on author_prof.id = item.author_id
        where item.is_global = true
          and item.org_root_id in (select private.user_org_roots(actor_id))
        order by item.created_at desc, item.id desc
        limit 1
      ),
      'global_announcements_count', (
        select count(*)::integer
        from feed_ops.items item
        where item.is_global = true
          and item.org_root_id in (select private.user_org_roots(actor_id))
      ),
      'requests_mine_active', (
        select count(*)::integer
        from requests_ops.service_requests r
        where r.requester_id = actor_id
          and r.status in ('PENDING', 'APPROVED', 'IN_PROGRESS')
          and r.org_root_id in (select private.user_org_roots(actor_id))
      ),
      'requests_inbox_pending', (
        select count(*)::integer
        from requests_ops.service_requests r
        where r.status = 'PENDING'
          and r.org_root_id in (select private.user_org_roots(actor_id))
          and private.can_approve_target_request(r.target_workspace_id, actor_id)
      ),
      'requests_org_active', (
        select count(*)::integer
        from requests_ops.service_requests r
        where r.status in ('PENDING', 'APPROVED', 'IN_PROGRESS')
          and r.org_root_id in (select private.user_org_roots(actor_id))
          and private.is_org_executive(r.org_root_id, actor_id)
      )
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

-- ============================================================================
-- 5. HAK EKSEKUSI RPC & HELPER PRIVATE
-- ============================================================================

revoke all on function
  private.org_root_for(uuid),
  private.user_org_roots(uuid),
  private.is_org_executive(uuid, uuid),
  private.can_approve_target_request(uuid, uuid),
  private.can_work_target_request(uuid, uuid),
  private.is_target_unit_member(uuid, uuid)
  from public, anon, authenticated;

revoke all on function
  public.feed_acknowledge_global(uuid, text),
  public.feed_global_list(integer),
  public.org_directory_units(),
  public.service_requests_list(text, text, uuid),
  public.service_request_create(jsonb),
  public.service_request_transition(uuid, text, text, text)
  from public, anon, authenticated;

grant execute on function
  public.feed_acknowledge_global(uuid, text),
  public.feed_global_list(integer),
  public.org_directory_units(),
  public.service_requests_list(text, text, uuid),
  public.service_request_create(jsonb),
  public.service_request_transition(uuid, text, text, text)
  to authenticated;
