-- Tier 2 Operations & Institutional Memory:
-- 1) Konfirmasi baca (acknowledge) pos lapangan pada pengumuman Feed Hari-H.
-- 2) Skema ops_core untuk Forda & Regional Readiness Tracker, Perizinan 39 HMD/Gedung,
--    dan Deliverables Sponsorship (Google Drive/Docs/Canva tetap sumber kebenaran berkas).
-- 3) Snapshot read-only Paket Estafet ILITS 2029 (handoff_snapshot) tanpa memaparkan PII.

-- ============================================================================
-- 1. FEED ACKNOWLEDGE (KONFIRMASI BACA POS HARI-H)
-- ============================================================================

create table feed_ops.acknowledgements (
  feed_item_id uuid not null references feed_ops.items(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id),
  user_id uuid not null references public.profiles(id),
  pos_label text check (pos_label is null or char_length(btrim(pos_label)) between 1 and 80),
  acknowledged_at timestamptz not null default statement_timestamp(),
  primary key (feed_item_id, user_id)
);

create index feed_acks_workspace_item_idx
  on feed_ops.acknowledgements (workspace_id, feed_item_id, acknowledged_at desc);

create index feed_acks_user_idx
  on feed_ops.acknowledgements (user_id);

alter table feed_ops.acknowledgements enable row level security;

create or replace function public.feed_list(
  p_workspace uuid,
  p_sub_event uuid default null,
  p_limit integer default 30
)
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
        split_part(author.email, '@', 1) as author,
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
            'actor', split_part(ack_user.email, '@', 1),
            'pos_label', ack.pos_label,
            'acknowledged_at', ack.acknowledged_at
          ) order by ack.acknowledged_at asc, ack.user_id asc)
          from feed_ops.acknowledgements ack
          join auth.users ack_user on ack_user.id = ack.user_id
          where ack.feed_item_id = item.id
        ), '[]'::jsonb) as acknowledgements
      from feed_ops.items item
      join auth.users author on author.id = item.author_id
      left join public.event_sub_events sub_event on sub_event.id = item.sub_event_id
      where item.workspace_id = p_workspace
        and (p_sub_event is null or item.sub_event_id = p_sub_event)
        and (
          actor_row.actor_position in ('KADIV', 'WAKADIV', 'STAFF_AHLI')
          or item.sub_event_id is null
          or item.sub_event_id = actor_row.actor_sub_event
        )
      order by item.created_at desc, item.id desc
      limit safe_limit
    ) as item_row
  ), '[]'::jsonb);
end;
$$;

create function public.feed_acknowledge(
  p_workspace uuid,
  p_item uuid,
  p_pos_label text default null
)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_row record;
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

  if not exists (
    select 1
    from feed_ops.items item
    where item.workspace_id = p_workspace
      and item.id = p_item
      and (
        actor_row.actor_position in ('KADIV', 'WAKADIV', 'STAFF_AHLI')
        or item.sub_event_id is null
        or item.sub_event_id = actor_row.actor_sub_event
      )
  ) then
    raise exception 'Pengumuman tidak ditemukan dalam cakupan akses Anda.' using errcode = '42501';
  end if;

  insert into feed_ops.acknowledgements (feed_item_id, workspace_id, user_id, pos_label, acknowledged_at)
  values (p_item, p_workspace, auth.uid(), clean_label, statement_timestamp())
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

-- ============================================================================
-- 2. SKEMA OPS_CORE (FORDA, PERIZINAN 39 HMD/GEDUNG, DELIVERABLES SPONSOR)
-- ============================================================================

create schema ops_core;
revoke all on schema ops_core from public, anon, authenticated;

create type ops_core.forda_permit_status as enum ('NOT_STARTED', 'IN_PROGRESS', 'APPROVED');
create type ops_core.subsidy_status as enum ('NONE', 'PROPOSED', 'APPROVED', 'DISBURSED');
create type ops_core.permit_stage as enum ('DRAFT', 'PARAF_PO', 'DIRMAWA', 'DEKANAT', 'TERBIT');
create type ops_core.deliverable_status as enum ('BELUM', 'PROSES', 'SELESAI');

create table ops_core.forda_regions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  region_name text not null check (char_length(btrim(region_name)) between 1 and 120),
  coordinator text not null check (char_length(btrim(coordinator)) between 1 and 120),
  school_permit_status ops_core.forda_permit_status not null default 'NOT_STARTED',
  target_participants integer not null default 0 check (target_participants between 0 and 100000),
  confirmed_participants integer not null default 0 check (confirmed_participants between 0 and 100000),
  subsidy_status ops_core.subsidy_status not null default 'NONE',
  drive_url text check (
    drive_url is null
    or (
      char_length(drive_url) <= 500
      and drive_url ~ '^https://(drive\.google\.com|docs\.google\.com)/'
    )
  ),
  note text check (note is null or char_length(note) <= 500),
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default statement_timestamp()
);

create index ops_forda_workspace_idx
  on ops_core.forda_regions (workspace_id, lower(region_name), id);
create index ops_forda_updated_by_idx
  on ops_core.forda_regions (updated_by);

create table ops_core.permits (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  sub_event_id uuid,
  unit_name text not null check (char_length(btrim(unit_name)) between 1 and 120),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  pic_name text not null check (char_length(btrim(pic_name)) between 1 and 120),
  stage ops_core.permit_stage not null default 'DRAFT',
  target_date date,
  doc_url text check (
    doc_url is null
    or (
      char_length(doc_url) <= 500
      and doc_url ~ '^https://(drive\.google\.com|docs\.google\.com)/'
    )
  ),
  note text check (note is null or char_length(note) <= 500),
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default statement_timestamp(),
  foreign key (workspace_id, sub_event_id) references public.event_sub_events (workspace_id, id)
);

create index ops_permits_workspace_stage_idx
  on ops_core.permits (workspace_id, stage, target_date nulls last, id);
create index ops_permits_sub_event_idx
  on ops_core.permits (workspace_id, sub_event_id);
create index ops_permits_updated_by_idx
  on ops_core.permits (updated_by);

create table ops_core.sponsor_deliverables (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  sponsor_name text not null check (char_length(btrim(sponsor_name)) between 1 and 120),
  tier_label text check (tier_label is null or char_length(btrim(tier_label)) <= 80),
  obligation text not null check (char_length(btrim(obligation)) between 1 and 200),
  pic_name text not null check (char_length(btrim(pic_name)) between 1 and 120),
  due_date date,
  status ops_core.deliverable_status not null default 'BELUM',
  proof_url text check (
    proof_url is null
    or (
      char_length(proof_url) <= 500
      and proof_url ~ '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
    )
  ),
  note text check (note is null or char_length(note) <= 500),
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default statement_timestamp()
);

create index ops_sponsors_workspace_status_idx
  on ops_core.sponsor_deliverables (workspace_id, status, due_date nulls last, id);
create index ops_sponsors_updated_by_idx
  on ops_core.sponsor_deliverables (updated_by);

alter table ops_core.forda_regions enable row level security;
alter table ops_core.permits enable row level security;
alter table ops_core.sponsor_deliverables enable row level security;

create function ops_core.require_member(p_workspace uuid)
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

create function public.ops_overview(p_workspace uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_row record;
begin
  select * into actor_row from ops_core.require_member(p_workspace);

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
        'updated_by', split_part(account.email, '@', 1),
        'updated_at', f.updated_at
      ) order by lower(f.region_name), f.id)
      from ops_core.forda_regions f
      left join auth.users account on account.id = f.updated_by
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
        'updated_by', split_part(account.email, '@', 1),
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
      where p.workspace_id = p_workspace
        and (
          actor_row.actor_position in ('KADIV', 'WAKADIV', 'STAFF_AHLI')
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
        'updated_by', split_part(account.email, '@', 1),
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
      left join auth.users account on account.id = s.updated_by
      where s.workspace_id = p_workspace
    ), '[]'::jsonb),
    'sub_events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id,
        'name', e.name,
        'event_date', e.event_date
      ) order by lower(e.name), e.id)
      from public.event_sub_events e
      where e.workspace_id = p_workspace
        and (
          actor_row.actor_position in ('KADIV', 'WAKADIV', 'STAFF_AHLI')
          or e.id = actor_row.actor_sub_event
        )
    ), '[]'::jsonb)
  );
end;
$$;

create function public.ops_save(
  p_workspace uuid,
  p_entity text,
  p_input jsonb
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_row record;
  action text := coalesce(nullif(p_input->>'action', ''), 'SAVE');
  target uuid := nullif(btrim(coalesce(p_input->>'id', '')), '')::uuid;
  saved_id uuid;

  -- Bidang Forda
  f_region text;
  f_coord text;
  f_permit text;
  f_subsidy text;
  f_target_raw text;
  f_confirmed_raw text;
  f_target integer;
  f_confirmed integer;
  f_drive text;
  f_note text;

  -- Bidang Perizinan
  p_sub_event uuid;
  p_unit text;
  p_title text;
  p_pic text;
  p_stage text;
  p_date_raw text;
  p_doc text;
  p_note text;

  -- Bidang Sponsor
  s_name text;
  s_tier text;
  s_obligation text;
  s_pic text;
  s_due_raw text;
  s_status text;
  s_proof text;
  s_note text;
begin
  select * into actor_row from ops_core.require_member(p_workspace);

  if p_entity not in ('FORDA', 'PERMIT', 'SPONSOR') then
    raise exception 'Jenis data koordinasi tidak valid.';
  end if;

  if action = 'DELETE' then
    if actor_row.actor_position not in ('KADIV', 'WAKADIV') then
      raise exception 'Hanya Kadiv atau Wakadiv yang dapat menghapus catatan koordinasi.' using errcode = '42501';
    end if;
    if target is null then
      raise exception 'ID catatan wajib diisi untuk penghapusan.';
    end if;

    if p_entity = 'FORDA' then
      delete from ops_core.forda_regions where workspace_id = p_workspace and id = target returning id into saved_id;
    elsif p_entity = 'PERMIT' then
      delete from ops_core.permits where workspace_id = p_workspace and id = target returning id into saved_id;
    else
      delete from ops_core.sponsor_deliverables where workspace_id = p_workspace and id = target returning id into saved_id;
    end if;

    if saved_id is null then
      raise exception 'Catatan koordinasi tidak ditemukan di workspace ini.';
    end if;
    return saved_id;
  end if;

  if actor_row.actor_position not in ('KADIV', 'WAKADIV', 'STAFF_AHLI') then
    raise exception 'Hanya Kadiv, Wakadiv, atau Staff Ahli yang dapat mengubah data koordinasi.' using errcode = '42501';
  end if;

  if p_entity = 'FORDA' then
    f_region := btrim(coalesce(p_input->>'region_name', ''));
    f_coord := btrim(coalesce(p_input->>'coordinator', ''));
    f_permit := coalesce(nullif(p_input->>'school_permit_status', ''), 'NOT_STARTED');
    f_subsidy := coalesce(nullif(p_input->>'subsidy_status', ''), 'NONE');
    f_target_raw := coalesce(nullif(btrim(coalesce(p_input->>'target_participants', '')), ''), '0');
    f_confirmed_raw := coalesce(nullif(btrim(coalesce(p_input->>'confirmed_participants', '')), ''), '0');
    f_drive := nullif(btrim(coalesce(p_input->>'drive_url', '')), '');
    f_note := nullif(btrim(coalesce(p_input->>'note', '')), '');

    if char_length(f_region) not between 1 and 120 then
      raise exception 'Nama Forda atau daerah harus antara 1 dan 120 karakter.';
    end if;
    if char_length(f_coord) not between 1 and 120 then
      raise exception 'Nama koordinator daerah harus antara 1 dan 120 karakter.';
    end if;
    if f_permit not in ('NOT_STARTED', 'IN_PROGRESS', 'APPROVED') then
      raise exception 'Status izin sekolah tidak valid.';
    end if;
    if f_subsidy not in ('NONE', 'PROPOSED', 'APPROVED', 'DISBURSED') then
      raise exception 'Status subsidi daerah tidak valid.';
    end if;
    if f_target_raw !~ '^[0-9]{1,6}$' or f_confirmed_raw !~ '^[0-9]{1,6}$' then
      raise exception 'Jumlah peserta harus berupa angka bulat non-negatif.';
    end if;
    f_target := f_target_raw::integer;
    f_confirmed := f_confirmed_raw::integer;
    if f_target > 100000 or f_confirmed > 100000 then
      raise exception 'Jumlah peserta maksimal 100.000 per daerah.';
    end if;
    if f_drive is not null and (
      char_length(f_drive) > 500
      or f_drive !~ '^https://(drive\.google\.com|docs\.google\.com)/'
    ) then
      raise exception 'Tautan berkas Forda harus menggunakan domain drive.google.com atau docs.google.com.';
    end if;
    if f_note is not null and char_length(f_note) > 500 then
      raise exception 'Catatan maksimal 500 karakter.';
    end if;

    if target is null then
      insert into ops_core.forda_regions (
        workspace_id, region_name, coordinator, school_permit_status,
        target_participants, confirmed_participants, subsidy_status,
        drive_url, note, updated_by, updated_at
      )
      values (
        p_workspace, f_region, f_coord, f_permit::ops_core.forda_permit_status,
        f_target, f_confirmed, f_subsidy::ops_core.subsidy_status,
        f_drive, f_note, auth.uid(), statement_timestamp()
      )
      returning id into saved_id;
    else
      update ops_core.forda_regions
      set region_name = f_region,
          coordinator = f_coord,
          school_permit_status = f_permit::ops_core.forda_permit_status,
          target_participants = f_target,
          confirmed_participants = f_confirmed,
          subsidy_status = f_subsidy::ops_core.subsidy_status,
          drive_url = f_drive,
          note = f_note,
          updated_by = auth.uid(),
          updated_at = statement_timestamp()
      where workspace_id = p_workspace and id = target
      returning id into saved_id;
      if saved_id is null then
        raise exception 'Data Forda tidak ditemukan di workspace ini.';
      end if;
    end if;
    return saved_id;

  elsif p_entity = 'PERMIT' then
    p_sub_event := nullif(btrim(coalesce(p_input->>'sub_event_id', '')), '')::uuid;
    p_unit := btrim(coalesce(p_input->>'unit_name', ''));
    p_title := btrim(coalesce(p_input->>'title', ''));
    p_pic := btrim(coalesce(p_input->>'pic_name', ''));
    p_stage := coalesce(nullif(p_input->>'stage', ''), 'DRAFT');
    p_date_raw := nullif(btrim(coalesce(p_input->>'target_date', '')), '');
    p_doc := nullif(btrim(coalesce(p_input->>'doc_url', '')), '');
    p_note := nullif(btrim(coalesce(p_input->>'note', '')), '');

    if char_length(p_unit) not between 1 and 120 then
      raise exception 'Nama HMD, departemen, atau gedung harus antara 1 dan 120 karakter.';
    end if;
    if char_length(p_title) not between 1 and 160 then
      raise exception 'Perihal surat perizinan harus antara 1 dan 160 karakter.';
    end if;
    if char_length(p_pic) not between 1 and 120 then
      raise exception 'Nama PIC perizinan harus antara 1 dan 120 karakter.';
    end if;
    if p_stage not in ('DRAFT', 'PARAF_PO', 'DIRMAWA', 'DEKANAT', 'TERBIT') then
      raise exception 'Tahap perizinan tidak valid.';
    end if;
    if p_date_raw is not null and p_date_raw !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception 'Format target tanggal harus YYYY-MM-DD.';
    end if;
    if p_doc is not null and (
      char_length(p_doc) > 500
      or p_doc !~ '^https://(drive\.google\.com|docs\.google\.com)/'
    ) then
      raise exception 'Tautan surat harus menggunakan domain drive.google.com atau docs.google.com.';
    end if;
    if p_note is not null and char_length(p_note) > 500 then
      raise exception 'Catatan maksimal 500 karakter.';
    end if;
    if p_sub_event is not null and not exists (
      select 1 from public.event_sub_events e where e.workspace_id = p_workspace and e.id = p_sub_event
    ) then
      raise exception 'Sub-event tidak ditemukan di workspace ini.';
    end if;

    if target is null then
      insert into ops_core.permits (
        workspace_id, sub_event_id, unit_name, title, pic_name, stage,
        target_date, doc_url, note, updated_by, updated_at
      )
      values (
        p_workspace, p_sub_event, p_unit, p_title, p_pic, p_stage::ops_core.permit_stage,
        p_date_raw::date, p_doc, p_note, auth.uid(), statement_timestamp()
      )
      returning id into saved_id;
    else
      update ops_core.permits
      set sub_event_id = p_sub_event,
          unit_name = p_unit,
          title = p_title,
          pic_name = p_pic,
          stage = p_stage::ops_core.permit_stage,
          target_date = p_date_raw::date,
          doc_url = p_doc,
          note = p_note,
          updated_by = auth.uid(),
          updated_at = statement_timestamp()
      where workspace_id = p_workspace and id = target
      returning id into saved_id;
      if saved_id is null then
        raise exception 'Data perizinan tidak ditemukan di workspace ini.';
      end if;
    end if;
    return saved_id;

  else
    s_name := btrim(coalesce(p_input->>'sponsor_name', ''));
    s_tier := nullif(btrim(coalesce(p_input->>'tier_label', '')), '');
    s_obligation := btrim(coalesce(p_input->>'obligation', ''));
    s_pic := btrim(coalesce(p_input->>'pic_name', ''));
    s_due_raw := nullif(btrim(coalesce(p_input->>'due_date', '')), '');
    s_status := coalesce(nullif(p_input->>'status', ''), 'BELUM');
    s_proof := nullif(btrim(coalesce(p_input->>'proof_url', '')), '');
    s_note := nullif(btrim(coalesce(p_input->>'note', '')), '');

    if char_length(s_name) not between 1 and 120 then
      raise exception 'Nama sponsor harus antara 1 dan 120 karakter.';
    end if;
    if s_tier is not null and char_length(s_tier) > 80 then
      raise exception 'Label paket atau tier maksimal 80 karakter.';
    end if;
    if char_length(s_obligation) not between 1 and 200 then
      raise exception 'Kewajiban sponsor harus antara 1 dan 200 karakter.';
    end if;
    if char_length(s_pic) not between 1 and 120 then
      raise exception 'Nama PIC deliverables harus antara 1 dan 120 karakter.';
    end if;
    if s_due_raw is not null and s_due_raw !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception 'Format tenggat harus YYYY-MM-DD.';
    end if;
    if s_status not in ('BELUM', 'PROSES', 'SELESAI') then
      raise exception 'Status deliverables sponsor tidak valid.';
    end if;
    if s_proof is not null and (
      char_length(s_proof) > 500
      or s_proof !~ '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
    ) then
      raise exception 'Tautan bukti harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.';
    end if;
    if s_note is not null and char_length(s_note) > 500 then
      raise exception 'Catatan maksimal 500 karakter.';
    end if;

    if target is null then
      insert into ops_core.sponsor_deliverables (
        workspace_id, sponsor_name, tier_label, obligation, pic_name,
        due_date, status, proof_url, note, updated_by, updated_at
      )
      values (
        p_workspace, s_name, s_tier, s_obligation, s_pic,
        s_due_raw::date, s_status::ops_core.deliverable_status,
        s_proof, s_note, auth.uid(), statement_timestamp()
      )
      returning id into saved_id;
    else
      update ops_core.sponsor_deliverables
      set sponsor_name = s_name,
          tier_label = s_tier,
          obligation = s_obligation,
          pic_name = s_pic,
          due_date = s_due_raw::date,
          status = s_status::ops_core.deliverable_status,
          proof_url = s_proof,
          note = s_note,
          updated_by = auth.uid(),
          updated_at = statement_timestamp()
      where workspace_id = p_workspace and id = target
      returning id into saved_id;
      if saved_id is null then
        raise exception 'Data deliverables sponsor tidak ditemukan di workspace ini.';
      end if;
    end if;
    return saved_id;
  end if;
end;
$$;

-- ============================================================================
-- 3. PAKET ESTAFET ILITS 2029 (INSTITUTIONAL MEMORY READ-ONLY SNAPSHOT)
-- ============================================================================

create function public.handoff_snapshot(p_workspace uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_row record;
  ws_name text;
  actor_label text;
  total_income numeric;
  total_outgoing numeric;
begin
  select * into actor_row from ops_core.require_member(p_workspace);

  if actor_row.actor_position not in ('KADIV', 'WAKADIV', 'STAFF_AHLI') then
    raise exception 'Ekspor Paket Estafet hanya tersedia untuk Kadiv, Wakadiv, atau Staff Ahli.' using errcode = '42501';
  end if;

  select w.name into ws_name from public.workspaces w where w.id = p_workspace;
  select split_part(u.email, '@', 1) into actor_label from auth.users u where u.id = auth.uid();

  select
    coalesce(sum(amount) filter (where kind = 'INCOME'), 0),
    coalesce(sum(amount) filter (where kind in ('EXPENSE', 'SETORAN')), 0)
  into total_income, total_outgoing
  from finance.transactions
  where workspace_id = p_workspace and status = 'APPROVED';

  return jsonb_build_object(
    'generated_at', statement_timestamp(),
    'workspace', jsonb_build_object(
      'id', p_workspace,
      'name', ws_name,
      'generated_by', coalesce(actor_label, 'panitia'),
      'position', actor_row.actor_position
    ),
    'members', jsonb_build_object(
      'total', (select count(*) from public.workspace_members m where m.workspace_id = p_workspace),
      'by_position', coalesce((
        select jsonb_object_agg(pos_group.pos, pos_group.total)
        from (
          select m.position::text as pos, count(*) as total
          from public.workspace_members m
          where m.workspace_id = p_workspace
          group by m.position
        ) pos_group
      ), '{}'::jsonb)
    ),
    'finance', jsonb_build_object(
      'income', trim_scale(total_income)::text,
      'outgoing', trim_scale(total_outgoing)::text,
      'balance', trim_scale(total_income - total_outgoing)::text,
      'status_counts', coalesce((
        select jsonb_object_agg(bucket.status, bucket.total)
        from (
          select status, count(*) as total
          from finance.transactions
          where workspace_id = p_workspace
          group by status
        ) bucket
      ), '{}'::jsonb),
      'budgets', coalesce((
        select jsonb_agg(jsonb_build_object(
          'name', b.name,
          'category', c.name,
          'start_day', b.start_day,
          'end_day', b.end_day,
          'amount', trim_scale(b.amount)::text,
          'realized', trim_scale(finance.amount_used(b))::text,
          'archived', b.archived_at is not null
        ) order by b.start_day desc, b.name)
        from finance.budgets b
        join finance.categories c on c.id = b.category_id
        where b.workspace_id = p_workspace
      ), '[]'::jsonb),
      'categories', coalesce((
        select jsonb_agg(jsonb_build_object(
          'name', c.name,
          'kind', c.kind,
          'approved_total', trim_scale(coalesce((
            select sum(t.amount)
            from finance.transactions t
            where t.workspace_id = p_workspace and t.category_id = c.id and t.status = 'APPROVED'
          ), 0))::text
        ) order by c.kind, c.name)
        from finance.categories c
        where c.workspace_id = p_workspace and c.archived_at is null
      ), '[]'::jsonb)
    ),
    'sub_events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id,
        'name', e.name,
        'event_date', e.event_date,
        'stations_total', (select count(*) from event_ops.stations st where st.sub_event_id = e.id),
        'stations_ready', (select count(*) from event_ops.stations st where st.sub_event_id = e.id and st.ready),
        'tasks_total', (select count(*) from event_ops.tasks tk where tk.sub_event_id = e.id),
        'tasks_done', (select count(*) from event_ops.tasks tk where tk.sub_event_id = e.id and tk.progress = 100),
        'avg_progress', coalesce((select round(avg(tk.progress))::integer from event_ops.tasks tk where tk.sub_event_id = e.id), 0),
        'rundown_count', (select count(*) from event_ops.rundown rd where rd.sub_event_id = e.id),
        'vip_count', (select count(*) from event_ops.vip_trackers vp where vp.sub_event_id = e.id)
      ) order by e.event_date nulls last, lower(e.name), e.id)
      from public.event_sub_events e
      where e.workspace_id = p_workspace
    ), '[]'::jsonb),
    'docs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', r.title,
        'kind', r.kind,
        'url', r.url,
        'sub_event', se.name,
        'note', r.note
      ) order by r.kind, lower(r.title), r.id)
      from docs_ops.resources r
      left join public.event_sub_events se on se.id = r.sub_event_id
      where r.workspace_id = p_workspace and r.archived_at is null
    ), '[]'::jsonb),
    'ops', jsonb_build_object(
      'forda', coalesce((
        select jsonb_agg(jsonb_build_object(
          'region_name', f.region_name,
          'coordinator', f.coordinator,
          'school_permit_status', f.school_permit_status,
          'target_participants', f.target_participants,
          'confirmed_participants', f.confirmed_participants,
          'subsidy_status', f.subsidy_status,
          'drive_url', f.drive_url,
          'note', f.note
        ) order by lower(f.region_name), f.id)
        from ops_core.forda_regions f
        where f.workspace_id = p_workspace
      ), '[]'::jsonb),
      'permits', coalesce((
        select jsonb_agg(jsonb_build_object(
          'unit_name', p.unit_name,
          'title', p.title,
          'sub_event', se.name,
          'pic_name', p.pic_name,
          'stage', p.stage,
          'target_date', p.target_date,
          'doc_url', p.doc_url,
          'note', p.note
        ) order by p.stage, p.target_date nulls last, lower(p.unit_name), p.id)
        from ops_core.permits p
        left join public.event_sub_events se on se.id = p.sub_event_id
        where p.workspace_id = p_workspace
      ), '[]'::jsonb),
      'sponsors', coalesce((
        select jsonb_agg(jsonb_build_object(
          'sponsor_name', s.sponsor_name,
          'tier_label', s.tier_label,
          'obligation', s.obligation,
          'pic_name', s.pic_name,
          'due_date', s.due_date,
          'status', s.status,
          'proof_url', s.proof_url,
          'note', s.note
        ) order by s.status, s.due_date nulls last, lower(s.sponsor_name), s.id)
        from ops_core.sponsor_deliverables s
        where s.workspace_id = p_workspace
      ), '[]'::jsonb)
    ),
    'feed', jsonb_build_object(
      'total_items', (select count(*) from feed_ops.items i where i.workspace_id = p_workspace),
      'total_acks', (select count(*) from feed_ops.acknowledgements a where a.workspace_id = p_workspace),
      'recent', coalesce((
        select jsonb_agg(row_item order by row_item.created_at desc, row_item.id desc)
        from (
          select
            i.id,
            i.kind,
            i.title,
            se.name as sub_event,
            i.created_at,
            (select count(*) from feed_ops.acknowledgements a where a.feed_item_id = i.id) as ack_count
          from feed_ops.items i
          left join public.event_sub_events se on se.id = i.sub_event_id
          where i.workspace_id = p_workspace
          order by i.created_at desc, i.id desc
          limit 20
        ) row_item
      ), '[]'::jsonb)
    )
  );
end;
$$;

revoke execute on function public.feed_list(uuid, uuid, integer) from public, anon, authenticated, service_role;
revoke execute on function public.feed_acknowledge(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke execute on function public.ops_overview(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.ops_save(uuid, text, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.handoff_snapshot(uuid) from public, anon, authenticated, service_role;

grant execute on function public.feed_list(uuid, uuid, integer) to authenticated;
grant execute on function public.feed_acknowledge(uuid, uuid, text) to authenticated;
grant execute on function public.ops_overview(uuid) to authenticated;
grant execute on function public.ops_save(uuid, text, jsonb) to authenticated;
grant execute on function public.handoff_snapshot(uuid) to authenticated;
