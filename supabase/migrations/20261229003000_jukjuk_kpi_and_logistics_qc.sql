-- ============================================================================
-- Migrasi 30 (Fase C): Jukjuk Role-Matrix Simultan Lintas Divisi, Mode Rotasi
--                      Paralel, KPI Scorecard Sub-Event, & Log QC Logistik
--
-- Cakupan:
-- 1. `event_ops.rundown`:
--    - Tambah kolom `division_assignments` (jsonb — peta instruksi simultan
--      untuk MC, SCREEN, LTE, SFS, PR, DAMEN, MS, MEDIC, CONSUM) dan
--      `rotation_group` (text — mode rotasi paralel Safari Faculty).
-- 2. `event_ops.sub_event_kpis`:
--    - Scorecard capaian KPI berbobot per sub-event (`weight_pct`,
--      `target_value`, `actual_value`, `unit_label`, `notes`).
-- 3. `event_ops.logistics_qc_logs`:
--    - Log Quality Control (QC) barang pinjaman sebelum/sesudah dipakai
--      (`LAYAK`, `RUSAK_RINGAN`, `TIDAK_LAYAK`, tautan foto Google Drive/Canva).
-- 4. Keamanan, Indeks, & Integrasi:
--    - RLS aktif penuh + `revoke all` dari public/anon/authenticated.
--    - Covering index pada SELURUH kolom Foreign Key (`0 unindexed FK`).
--    - RPC `public.event_hub_detail`, `public.event_hub_write`,
--      `public.event_kpi_save`, `public.event_qc_save`, dan
--      `public.org_performance_report` (`set search_path = public, pg_temp`).
-- ============================================================================

-- 1. Perluas `event_ops.rundown` untuk Jukjuk Simultan & Rotasi Paralel
alter table event_ops.rundown
  add column if not exists division_assignments jsonb not null default '{}'::jsonb,
  add column if not exists rotation_group text;

alter table event_ops.rundown
  drop constraint if exists rundown_division_assignments_check,
  drop constraint if exists rundown_rotation_group_check;

alter table event_ops.rundown
  add constraint rundown_division_assignments_check
    check (jsonb_typeof(division_assignments) = 'object' and octet_length(division_assignments::text) <= 4096),
  add constraint rundown_rotation_group_check
    check (rotation_group is null or char_length(btrim(rotation_group)) between 1 and 80);

-- 2. Tabel KPI Capaian Sub-Event (`event_ops.sub_event_kpis`)
create table if not exists event_ops.sub_event_kpis (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  sub_event_id uuid not null,
  indicator_name text not null check (char_length(btrim(indicator_name)) between 2 and 160),
  weight_pct numeric(5, 2) not null default 0 check (weight_pct >= 0 and weight_pct <= 100),
  target_value numeric(14, 2) not null check (target_value > 0),
  actual_value numeric(14, 2) not null default 0 check (actual_value >= 0),
  unit_label text not null default 'unit' check (char_length(btrim(unit_label)) between 1 and 40),
  notes text check (notes is null or char_length(btrim(notes)) <= 500),
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  foreign key (workspace_id, sub_event_id)
    references public.event_sub_events (workspace_id, id) on delete cascade
);

create index if not exists idx_sub_event_kpis_scope
  on event_ops.sub_event_kpis (workspace_id, sub_event_id, indicator_name);
create index if not exists idx_sub_event_kpis_updated_by
  on event_ops.sub_event_kpis (updated_by);

alter table event_ops.sub_event_kpis enable row level security;
revoke all on table event_ops.sub_event_kpis from public, anon, authenticated;

-- 3. Tabel Log Quality Control (QC) Barang Pinjaman (`event_ops.logistics_qc_logs`)
create table if not exists event_ops.logistics_qc_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  sub_event_id uuid not null,
  department_or_vendor text not null check (char_length(btrim(department_or_vendor)) between 2 and 140),
  item_name text not null check (char_length(btrim(item_name)) between 2 and 160),
  specification text check (specification is null or char_length(btrim(specification)) <= 300),
  quantity integer not null default 1 check (quantity between 1 and 100000),
  condition_before text check (condition_before is null or char_length(btrim(condition_before)) <= 400),
  condition_after text check (condition_after is null or char_length(btrim(condition_after)) <= 400),
  feasibility_status text not null default 'LAYAK' check (
    feasibility_status in ('LAYAK', 'RUSAK_RINGAN', 'TIDAK_LAYAK')
  ),
  before_photo_url text check (
    before_photo_url is null
    or (
      char_length(before_photo_url) <= 500
      and before_photo_url ~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
    )
  ),
  after_photo_url text check (
    after_photo_url is null
    or (
      char_length(after_photo_url) <= 500
      and after_photo_url ~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
    )
  ),
  pic_profile_id uuid references public.profiles(id) on delete set null,
  checked_at timestamptz not null default statement_timestamp(),
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  foreign key (workspace_id, sub_event_id)
    references public.event_sub_events (workspace_id, id) on delete cascade
);

create index if not exists idx_logistics_qc_logs_scope
  on event_ops.logistics_qc_logs (workspace_id, sub_event_id, feasibility_status, checked_at desc);
create index if not exists idx_logistics_qc_logs_pic_profile_id
  on event_ops.logistics_qc_logs (pic_profile_id);

alter table event_ops.logistics_qc_logs enable row level security;
revoke all on table event_ops.logistics_qc_logs from public, anon, authenticated;

-- 4. Perbarui `event_ops.save_plan` & `public.event_hub_write` untuk Jukjuk & Rotasi Paralel
create or replace function event_ops.save_plan(p_workspace uuid, p_event uuid, p_command text, p_input jsonb)
returns uuid
language plpgsql
set search_path = public, pg_temp
as $$
declare
  target uuid := nullif(p_input->>'id', '')::uuid;
  station uuid := nullif(p_input->>'station', '')::uuid;
  requested_owner uuid := nullif(p_input->>'owner', '')::uuid;
  edited uuid;
  requested_title text := btrim(p_input->>'title');
  requested_date text := nullif(btrim(coalesce(p_input->>'event_date', '')), '');
  requested_rotation text := nullif(btrim(coalesce(p_input->>'rotation_group', '')), '');
  requested_assignments jsonb := coalesce(p_input->'division_assignments', '{}'::jsonb);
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
      if jsonb_typeof(requested_assignments) <> 'object' or octet_length(requested_assignments::text) > 4096 then
        raise exception 'Format peta instruksi Jukjuk lintas divisi tidak valid.';
      end if;
      if requested_rotation is not null and char_length(requested_rotation) > 80 then
        raise exception 'Label grup rotasi maksimal 80 karakter.';
      end if;
      if target is null then
        insert into event_ops.rundown (
          workspace_id, sub_event_id, title, starts_at, ends_at, station_id, note,
          division_assignments, rotation_group
        )
        values (
          p_workspace, p_event, requested_title, start_time, end_time, station,
          nullif(btrim(p_input->>'note'), ''),
          requested_assignments, requested_rotation
        )
        returning id into edited;
      else
        update event_ops.rundown item
        set title = requested_title,
            starts_at = start_time,
            ends_at = end_time,
            station_id = station,
            note = nullif(btrim(p_input->>'note'), ''),
            division_assignments = case
              when p_input ? 'division_assignments' then requested_assignments
              else item.division_assignments
            end,
            rotation_group = case
              when p_input ? 'rotation_group' then requested_rotation
              else item.rotation_group
            end
        where item.workspace_id = p_workspace and item.sub_event_id = p_event and item.id = target
        returning id into edited;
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

create or replace function public.event_hub_write(p_workspace uuid, p_event uuid, p_command text, p_input jsonb, p_request uuid)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  actor_position public.organization_position;
  actor uuid := auth.uid();
  receipt event_ops.requests;
  result uuid;
begin
  if p_request is null or p_command is null or jsonb_typeof(p_input) is distinct from 'object'
    or octet_length(p_input::text) > 16384 then raise exception 'Permintaan tidak valid.'; end if;

  perform event_ops.require_scope(p_workspace, p_event);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text, 2028));
  actor_position := event_ops.require_scope(p_workspace, p_event);
  if p_command <> 'PROGRESS_PROPOSE' and not private.can_manage_event(actor_position) then
    raise exception 'Aksi ini hanya tersedia untuk Kasubdiv/Wakasubdiv ke atas.' using errcode = '42501';
  end if;

  select * into receipt from event_ops.requests
  where sub_event_id = p_event and actor_id = actor and request_id = p_request;
  if found then
    if receipt.command <> p_command or receipt.input <> p_input then raise exception 'ID permintaan sudah dipakai.'; end if;
    return receipt.result;
  end if;

  case p_command
    when 'PROGRESS_PROPOSE' then result := event_ops.propose(p_workspace, p_event, p_input);
    when 'PROGRESS_REVIEW' then result := event_ops.review(p_workspace, p_event, p_input);
    else result := event_ops.save_plan(p_workspace, p_event, p_command, p_input);
  end case;

  insert into event_ops.requests (sub_event_id, actor_id, request_id, command, input, result)
  values (p_event, actor, p_request, p_command, p_input, result);
  return result;
end;
$$;

-- 5. Perbarui `public.event_hub_detail` untuk memuat Jukjuk, KPI Scorecard, & Log QC
create or replace function public.event_hub_detail(p_workspace uuid, p_event uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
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
        'note', item.note,
        'division_assignments', item.division_assignments,
        'rotation_group', item.rotation_group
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
    'kpis', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', k.id,
        'indicator_name', k.indicator_name,
        'weight_pct', k.weight_pct::float8,
        'target_value', k.target_value::float8,
        'actual_value', k.actual_value::float8,
        'unit_label', k.unit_label,
        'achievement_pct', round(least(100::numeric, (k.actual_value / k.target_value) * 100), 2)::float8,
        'raw_achievement_pct', round((k.actual_value / k.target_value) * 100, 2)::float8,
        'notes', k.notes,
        'updated_by', private.display_label(u_prof.full_name, u_acc.email),
        'updated_at', k.updated_at
      ) order by k.weight_pct desc, lower(k.indicator_name), k.id)
      from event_ops.sub_event_kpis k
      left join auth.users u_acc on u_acc.id = k.updated_by
      left join public.profiles u_prof on u_prof.id = k.updated_by
      where k.workspace_id = p_workspace and k.sub_event_id = p_event
    ), '[]'::jsonb),
    'qc_logs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id,
        'department_or_vendor', q.department_or_vendor,
        'item_name', q.item_name,
        'specification', q.specification,
        'quantity', q.quantity,
        'condition_before', q.condition_before,
        'condition_after', q.condition_after,
        'feasibility_status', q.feasibility_status,
        'before_photo_url', q.before_photo_url,
        'after_photo_url', q.after_photo_url,
        'pic_profile_id', q.pic_profile_id,
        'pic_name', private.display_label(p_prof.full_name, p_acc.email),
        'checked_at', q.checked_at,
        'updated_at', q.updated_at
      ) order by q.checked_at desc, q.id desc)
      from event_ops.logistics_qc_logs q
      left join auth.users p_acc on p_acc.id = q.pic_profile_id
      left join public.profiles p_prof on p_prof.id = q.pic_profile_id
      where q.workspace_id = p_workspace and q.sub_event_id = p_event
    ), '[]'::jsonb),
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

-- 6. RPC Simpan / Hapus KPI Sub-Event (`public.event_kpi_save`)
create or replace function public.event_kpi_save(p_workspace uuid, p_event uuid, p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  actor_position public.organization_position := event_ops.require_scope(p_workspace, p_event);
  v_action text := upper(btrim(coalesce(p_input->>'action', 'SAVE')));
  v_id uuid := null;
  v_name text := btrim(coalesce(p_input->>'indicator_name', ''));
  v_weight numeric(5, 2) := 0;
  v_target numeric(14, 2) := 0;
  v_actual numeric(14, 2) := 0;
  v_unit text := btrim(coalesce(p_input->>'unit_label', 'unit'));
  v_notes text := nullif(btrim(coalesce(p_input->>'notes', '')), '');
  v_saved_id uuid;
begin
  if not private.can_manage_event(actor_position) then
    raise exception 'Pengelolaan KPI capaian sub-event hanya tersedia untuk Kasubdiv/Wakasubdiv ke atas.' using errcode = '42501';
  end if;

  if p_input is null or jsonb_typeof(p_input) <> 'object' then
    raise exception 'Format data KPI tidak valid.';
  end if;

  if nullif(btrim(coalesce(p_input->>'id', '')), '') is not null then
    begin
      v_id := btrim(p_input->>'id')::uuid;
    exception when invalid_text_representation then
      raise exception 'ID KPI tidak valid.';
    end;
  end if;

  if v_action = 'DELETE' then
    if v_id is null then raise exception 'ID KPI wajib diisi untuk menghapus.'; end if;
    delete from event_ops.sub_event_kpis
    where workspace_id = p_workspace and sub_event_id = p_event and id = v_id
    returning id into v_saved_id;
    if not found then raise exception 'Indikator KPI tidak ditemukan.'; end if;
    return v_saved_id;
  end if;

  if char_length(v_name) not between 2 and 160 then
    raise exception 'Nama indikator KPI harus antara 2 dan 160 karakter.';
  end if;
  if char_length(v_unit) not between 1 and 40 then
    raise exception 'Satuan indikator KPI harus antara 1 dan 40 karakter.';
  end if;
  if v_notes is not null and char_length(v_notes) > 500 then
    raise exception 'Catatan KPI maksimal 500 karakter.';
  end if;

  begin
    v_weight := (btrim(coalesce(p_input->>'weight_pct', '0')))::numeric(5, 2);
    v_target := (btrim(coalesce(p_input->>'target_value', '0')))::numeric(14, 2);
    v_actual := (btrim(coalesce(p_input->>'actual_value', '0')))::numeric(14, 2);
  exception when others then
    raise exception 'Format angka bobot, target, atau realisasi KPI tidak valid.';
  end;

  if v_weight < 0 or v_weight > 100 then
    raise exception 'Bobot KPI harus antara 0 dan 100 persen.';
  end if;
  if v_target <= 0 then
    raise exception 'Nilai target KPI harus lebih dari 0.';
  end if;
  if v_actual < 0 then
    raise exception 'Nilai capaian aktual KPI tidak boleh negatif.';
  end if;

  if v_id is null then
    insert into event_ops.sub_event_kpis (
      workspace_id, sub_event_id, indicator_name, weight_pct,
      target_value, actual_value, unit_label, notes, updated_by
    ) values (
      p_workspace, p_event, v_name, v_weight,
      v_target, v_actual, v_unit, v_notes, auth.uid()
    )
    returning id into v_saved_id;
  else
    update event_ops.sub_event_kpis
    set indicator_name = v_name,
        weight_pct = v_weight,
        target_value = v_target,
        actual_value = v_actual,
        unit_label = v_unit,
        notes = v_notes,
        updated_by = auth.uid(),
        updated_at = statement_timestamp()
    where workspace_id = p_workspace and sub_event_id = p_event and id = v_id
    returning id into v_saved_id;
    if not found then raise exception 'Indikator KPI tidak ditemukan.'; end if;
  end if;

  return v_saved_id;
end;
$$;

-- 7. RPC Simpan / Hapus Log QC Barang Pinjaman (`public.event_qc_save`)
create or replace function public.event_qc_save(p_workspace uuid, p_event uuid, p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  actor_position public.organization_position := event_ops.require_scope(p_workspace, p_event);
  v_action text := upper(btrim(coalesce(p_input->>'action', 'SAVE')));
  v_id uuid := null;
  v_vendor text := btrim(coalesce(p_input->>'department_or_vendor', ''));
  v_item text := btrim(coalesce(p_input->>'item_name', ''));
  v_spec text := nullif(btrim(coalesce(p_input->>'specification', '')), '');
  v_qty_raw text := btrim(coalesce(p_input->>'quantity', '1'));
  v_qty integer := 1;
  v_cond_before text := nullif(btrim(coalesce(p_input->>'condition_before', '')), '');
  v_cond_after text := nullif(btrim(coalesce(p_input->>'condition_after', '')), '');
  v_status text := upper(btrim(coalesce(p_input->>'feasibility_status', 'LAYAK')));
  v_before_url text := nullif(btrim(coalesce(p_input->>'before_photo_url', '')), '');
  v_after_url text := nullif(btrim(coalesce(p_input->>'after_photo_url', '')), '');
  v_saved_id uuid;
begin
  if p_input is null or jsonb_typeof(p_input) <> 'object' then
    raise exception 'Format log QC logistik tidak valid.';
  end if;

  if nullif(btrim(coalesce(p_input->>'id', '')), '') is not null then
    begin
      v_id := btrim(p_input->>'id')::uuid;
    exception when invalid_text_representation then
      raise exception 'ID log QC tidak valid.';
    end;
  end if;

  if v_action = 'DELETE' then
    if not private.can_manage_event(actor_position) then
      raise exception 'Hanya Kasubdiv/Wakasubdiv ke atas yang dapat menghapus log QC.' using errcode = '42501';
    end if;
    if v_id is null then raise exception 'ID log QC wajib diisi untuk menghapus.'; end if;
    delete from event_ops.logistics_qc_logs
    where workspace_id = p_workspace and sub_event_id = p_event and id = v_id
    returning id into v_saved_id;
    if not found then raise exception 'Log QC tidak ditemukan.'; end if;
    return v_saved_id;
  end if;

  if char_length(v_vendor) not between 2 and 140 then
    raise exception 'Nama departemen atau vendor peminjam harus antara 2 dan 140 karakter.';
  end if;
  if char_length(v_item) not between 2 and 160 then
    raise exception 'Nama barang harus antara 2 dan 160 karakter.';
  end if;
  if v_spec is not null and char_length(v_spec) > 300 then
    raise exception 'Spesifikasi barang maksimal 300 karakter.';
  end if;
  if v_qty_raw !~ '^[0-9]{1,6}$' then
    raise exception 'Jumlah barang harus angka bulat antara 1 dan 100000.';
  end if;
  v_qty := v_qty_raw::integer;
  if v_qty < 1 or v_qty > 100000 then
    raise exception 'Jumlah barang harus antara 1 dan 100000.';
  end if;
  if v_cond_before is not null and char_length(v_cond_before) > 400 then
    raise exception 'Kondisi sebelum pakai maksimal 400 karakter.';
  end if;
  if v_cond_after is not null and char_length(v_cond_after) > 400 then
    raise exception 'Kondisi sesudah pakai maksimal 400 karakter.';
  end if;
  if v_status not in ('LAYAK', 'RUSAK_RINGAN', 'TIDAK_LAYAK') then
    raise exception 'Status kelayakan barang tidak valid.';
  end if;
  if v_before_url is not null and (
    char_length(v_before_url) > 500
    or v_before_url !~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
  ) then
    raise exception 'Tautan foto QC sebelum pakai harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.';
  end if;
  if v_after_url is not null and (
    char_length(v_after_url) > 500
    or v_after_url !~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
  ) then
    raise exception 'Tautan foto QC sesudah pakai harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.';
  end if;

  if v_id is null then
    insert into event_ops.logistics_qc_logs (
      workspace_id, sub_event_id, department_or_vendor, item_name,
      specification, quantity, condition_before, condition_after,
      feasibility_status, before_photo_url, after_photo_url,
      pic_profile_id, checked_at
    ) values (
      p_workspace, p_event, v_vendor, v_item,
      v_spec, v_qty, v_cond_before, v_cond_after,
      v_status, v_before_url, v_after_url,
      auth.uid(), statement_timestamp()
    )
    returning id into v_saved_id;
  else
    update event_ops.logistics_qc_logs
    set department_or_vendor = v_vendor,
        item_name = v_item,
        specification = v_spec,
        quantity = v_qty,
        condition_before = v_cond_before,
        condition_after = v_cond_after,
        feasibility_status = v_status,
        before_photo_url = v_before_url,
        after_photo_url = v_after_url,
        pic_profile_id = auth.uid(),
        checked_at = statement_timestamp(),
        updated_at = statement_timestamp()
    where workspace_id = p_workspace and sub_event_id = p_event and id = v_id
    returning id into v_saved_id;
    if not found then raise exception 'Log QC tidak ditemukan.'; end if;
  end if;

  return v_saved_id;
end;
$$;

-- 8. Perbarui `public.org_performance_report` agar memuat KPI Scorecard Sub-Event & QC Logistik
create or replace function public.org_performance_report()
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  v_today date := (statement_timestamp() at time zone 'Asia/Jakarta')::date;
  v_is_exec boolean;
  v_can_finance boolean;
  v_org_name text;

  v_req_total integer := 0;
  v_req_completed integer := 0;
  v_req_pending integer := 0;
  v_req_in_progress integer := 0;
  v_req_revision integer := 0;
  v_req_rejected integer := 0;
  v_req_ontime integer := 0;
  v_req_with_due_done integer := 0;
  v_req_revised_any integer := 0;
  v_req_avg_hours numeric := 0;

  v_meet_total integer := 0;
  v_meet_checkins integer := 0;
  v_meet_actions_total integer := 0;
  v_meet_actions_done integer := 0;

  v_forda_total integer := 0;
  v_forda_permitted integer := 0;
  v_forda_target integer := 0;
  v_forda_confirmed integer := 0;
  v_forda_disbursed integer := 0;

  v_sub_events_total integer := 0;
  v_stations_total integer := 0;
  v_stations_ready integer := 0;
  v_tasks_total integer := 0;
  v_tasks_done integer := 0;
  v_tasks_avg integer := 0;

  v_permits_total integer := 0;
  v_permits_issued integer := 0;

  v_sponsors_total integer := 0;
  v_sponsors_done integer := 0;

  v_kpi_total integer := 0;
  v_kpi_on_target integer := 0;
  v_kpi_weighted_pct numeric := 0;

  v_qc_total integer := 0;
  v_qc_layak integer := 0;
  v_qc_rusak_ringan integer := 0;
  v_qc_tidak_layak integer := 0;

  v_fin_income numeric := 0;
  v_fin_outgoing numeric := 0;
  v_fin_pending integer := 0;
  v_fin_budget_amount numeric := 0;
  v_fin_budget_realized numeric := 0;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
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

  v_can_finance := exists (
    select 1
    from private.accessible_workspaces_for(actor_id) aw
    where aw.kind = 'ORGANISASI'
      and private.can_access_finance(aw.position)
  );

  select w.name into v_org_name
  from public.workspaces w
  where w.id in (select private.user_org_roots(actor_id))
  order by lower(w.name)
  limit 1;

  select
    count(*)::integer,
    count(*) filter (where r.status = 'COMPLETED')::integer,
    count(*) filter (where r.status = 'PENDING')::integer,
    count(*) filter (where r.status in ('APPROVED', 'IN_PROGRESS'))::integer,
    count(*) filter (where r.status = 'REVISION_REQUESTED')::integer,
    count(*) filter (where r.status = 'REJECTED')::integer,
    count(*) filter (where r.status = 'COMPLETED' and r.due_date is not null and (r.updated_at at time zone 'Asia/Jakarta')::date <= r.due_date)::integer,
    count(*) filter (where r.status = 'COMPLETED' and r.due_date is not null)::integer,
    count(*) filter (where r.revision_count > 0)::integer,
    coalesce(round(avg(extract(epoch from (r.updated_at - r.created_at)) / 3600.0) filter (where r.status = 'COMPLETED'), 1), 0)
  into
    v_req_total, v_req_completed, v_req_pending, v_req_in_progress, v_req_revision,
    v_req_rejected, v_req_ontime, v_req_with_due_done, v_req_revised_any, v_req_avg_hours
  from requests_ops.service_requests r
  where r.org_root_id in (select private.user_org_roots(actor_id))
    and (
      private.is_org_executive(r.org_root_id, actor_id)
      or r.requester_id = actor_id
      or private.is_target_unit_member(r.target_workspace_id, actor_id)
    );

  select
    count(*)::integer,
    coalesce(sum((select count(*) from meetings_ops.attendances a where a.meeting_id = m.id)), 0)::integer,
    coalesce(sum(jsonb_array_length(m.action_items)), 0)::integer,
    coalesce(sum((
      select count(*) from jsonb_array_elements(m.action_items) elem
      where coalesce((elem->>'done')::boolean, false)
    )), 0)::integer
  into v_meet_total, v_meet_checkins, v_meet_actions_total, v_meet_actions_done
  from meetings_ops.meetings m
  join public.workspaces ws on ws.id = m.workspace_id
  where m.org_root_id in (select private.user_org_roots(actor_id))
    and (
      ws.unit_type = 'EXECUTIVE'
      or exists (
        select 1 from private.accessible_workspaces_for(actor_id) aw
        where aw.workspace_id = m.workspace_id
      )
    );

  select
    count(*)::integer,
    count(*) filter (where f.school_permit_status = 'APPROVED')::integer,
    coalesce(sum(f.target_participants), 0)::integer,
    coalesce(sum(f.confirmed_participants), 0)::integer,
    count(*) filter (where f.subsidy_status = 'DISBURSED')::integer
  into v_forda_total, v_forda_permitted, v_forda_target, v_forda_confirmed, v_forda_disbursed
  from private.accessible_workspaces_for(actor_id) aw
  join ops_core.forda_regions f on f.workspace_id = aw.workspace_id
  where aw.kind = 'ORGANISASI';

  select count(*)::integer into v_sub_events_total
  from private.accessible_workspaces_for(actor_id) aw
  join public.event_sub_events se on se.workspace_id = aw.workspace_id
  where aw.kind = 'ORGANISASI'
    and (private.has_full_event_scope(aw.position) or se.id = aw.sub_event_id);

  select
    count(*)::integer,
    count(*) filter (where st.ready)::integer
  into v_stations_total, v_stations_ready
  from private.accessible_workspaces_for(actor_id) aw
  join event_ops.stations st on st.workspace_id = aw.workspace_id
  where aw.kind = 'ORGANISASI'
    and (private.has_full_event_scope(aw.position) or st.sub_event_id = aw.sub_event_id);

  select
    count(*)::integer,
    count(*) filter (where tk.progress = 100)::integer,
    coalesce(round(avg(tk.progress))::integer, 0)
  into v_tasks_total, v_tasks_done, v_tasks_avg
  from private.accessible_workspaces_for(actor_id) aw
  join event_ops.tasks tk on tk.workspace_id = aw.workspace_id
  where aw.kind = 'ORGANISASI'
    and (private.has_full_event_scope(aw.position) or tk.sub_event_id = aw.sub_event_id);

  select
    count(*)::integer,
    count(*) filter (where p.stage = 'TERBIT')::integer
  into v_permits_total, v_permits_issued
  from private.accessible_workspaces_for(actor_id) aw
  join ops_core.permits p on p.workspace_id = aw.workspace_id
  where aw.kind = 'ORGANISASI'
    and (private.has_full_event_scope(aw.position) or p.sub_event_id is null or p.sub_event_id = aw.sub_event_id);

  select
    count(*)::integer,
    count(*) filter (where s.status = 'SELESAI')::integer
  into v_sponsors_total, v_sponsors_done
  from private.accessible_workspaces_for(actor_id) aw
  join ops_core.sponsor_deliverables s on s.workspace_id = aw.workspace_id
  where aw.kind = 'ORGANISASI';

  -- Metrik KPI Sub-Event Berbobot
  select
    count(*)::integer,
    count(*) filter (where k.actual_value >= k.target_value)::integer,
    case
      when coalesce(sum(k.weight_pct), 0) > 0 then
        round(
          sum(least(100::numeric, (k.actual_value / k.target_value) * 100) * k.weight_pct)
          / sum(k.weight_pct),
          2
        )
      when count(*) > 0 then
        round(avg(least(100::numeric, (k.actual_value / k.target_value) * 100)), 2)
      else 0
    end
  into v_kpi_total, v_kpi_on_target, v_kpi_weighted_pct
  from private.accessible_workspaces_for(actor_id) aw
  join event_ops.sub_event_kpis k on k.workspace_id = aw.workspace_id
  where aw.kind = 'ORGANISASI'
    and (private.has_full_event_scope(aw.position) or k.sub_event_id = aw.sub_event_id);

  -- Metrik Log QC Barang Pinjaman
  select
    count(*)::integer,
    count(*) filter (where q.feasibility_status = 'LAYAK')::integer,
    count(*) filter (where q.feasibility_status = 'RUSAK_RINGAN')::integer,
    count(*) filter (where q.feasibility_status = 'TIDAK_LAYAK')::integer
  into v_qc_total, v_qc_layak, v_qc_rusak_ringan, v_qc_tidak_layak
  from private.accessible_workspaces_for(actor_id) aw
  join event_ops.logistics_qc_logs q on q.workspace_id = aw.workspace_id
  where aw.kind = 'ORGANISASI'
    and (private.has_full_event_scope(aw.position) or q.sub_event_id = aw.sub_event_id);

  if v_can_finance then
    select
      coalesce(sum(t.amount) filter (where t.kind = 'INCOME' and t.status = 'APPROVED'), 0),
      coalesce(sum(t.amount) filter (where t.kind in ('EXPENSE', 'SETORAN') and t.status = 'APPROVED'), 0),
      count(*) filter (where t.status = 'PENDING')::integer
    into v_fin_income, v_fin_outgoing, v_fin_pending
    from private.accessible_workspaces_for(actor_id) aw
    join finance.transactions t on t.workspace_id = aw.workspace_id
    where aw.kind = 'ORGANISASI'
      and private.can_access_finance(aw.position);

    select
      coalesce(sum(b.amount), 0),
      coalesce(sum(finance.amount_used(b)), 0)
    into v_fin_budget_amount, v_fin_budget_realized
    from private.accessible_workspaces_for(actor_id) aw
    join finance.budgets b on b.workspace_id = aw.workspace_id
    where aw.kind = 'ORGANISASI'
      and b.archived_at is null
      and private.can_access_finance(aw.position);
  end if;

  return jsonb_build_object(
    'generated_at', statement_timestamp(),
    'today', v_today,
    'org_name', coalesce(v_org_name, 'ILITS 2028'),
    'is_executive', v_is_exec,
    'can_see_finance', v_can_finance,
    'requests', jsonb_build_object(
      'total', v_req_total,
      'completed', v_req_completed,
      'pending', v_req_pending,
      'in_progress', v_req_in_progress,
      'revision_requested', v_req_revision,
      'rejected', v_req_rejected,
      'completion_rate', case when v_req_total > 0 then round((v_req_completed::numeric / v_req_total) * 100)::integer else 0 end,
      'on_time_rate', case when v_req_with_due_done > 0 then round((v_req_ontime::numeric / v_req_with_due_done) * 100)::integer else 100 end,
      'revision_rate', case when v_req_total > 0 then round((v_req_revised_any::numeric / v_req_total) * 100)::integer else 0 end,
      'avg_turnaround_hours', v_req_avg_hours,
      'by_division', coalesce((
        select jsonb_agg(jsonb_build_object(
          'unit_id', grp.target_workspace_id,
          'unit_name', grp.unit_name,
          'total', grp.total,
          'completed', grp.completed,
          'active', grp.active,
          'overdue', grp.overdue
        ) order by grp.total desc, lower(grp.unit_name) asc)
        from (
          select
            r.target_workspace_id,
            tgt.name as unit_name,
            count(*)::integer as total,
            count(*) filter (where r.status = 'COMPLETED')::integer as completed,
            count(*) filter (where r.status in ('PENDING', 'APPROVED', 'IN_PROGRESS', 'REVISION_REQUESTED'))::integer as active,
            count(*) filter (where r.status in ('PENDING', 'APPROVED', 'IN_PROGRESS', 'REVISION_REQUESTED') and r.due_date is not null and r.due_date < v_today)::integer as overdue
          from requests_ops.service_requests r
          join public.workspaces tgt on tgt.id = r.target_workspace_id
          where r.org_root_id in (select private.user_org_roots(actor_id))
            and (
              private.is_org_executive(r.org_root_id, actor_id)
              or r.requester_id = actor_id
              or private.is_target_unit_member(r.target_workspace_id, actor_id)
            )
          group by r.target_workspace_id, tgt.name
        ) grp
      ), '[]'::jsonb),
      'by_category', coalesce((
        select jsonb_agg(jsonb_build_object(
          'category', cat.category,
          'total', cat.total,
          'completed', cat.completed
        ) order by cat.total desc, cat.category asc)
        from (
          select
            r.category,
            count(*)::integer as total,
            count(*) filter (where r.status = 'COMPLETED')::integer as completed
          from requests_ops.service_requests r
          where r.org_root_id in (select private.user_org_roots(actor_id))
            and (
              private.is_org_executive(r.org_root_id, actor_id)
              or r.requester_id = actor_id
              or private.is_target_unit_member(r.target_workspace_id, actor_id)
            )
          group by r.category
        ) cat
      ), '[]'::jsonb)
    ),
    'meetings', jsonb_build_object(
      'total_meetings', v_meet_total,
      'total_checkins', v_meet_checkins,
      'avg_attendees', case when v_meet_total > 0 then round(v_meet_checkins::numeric / v_meet_total, 1) else 0 end,
      'action_items_total', v_meet_actions_total,
      'action_items_done', v_meet_actions_done
    ),
    'forda', jsonb_build_object(
      'total_regions', v_forda_total,
      'permitted_regions', v_forda_permitted,
      'permit_rate', case when v_forda_total > 0 then round((v_forda_permitted::numeric / v_forda_total) * 100)::integer else 0 end,
      'target_participants', v_forda_target,
      'confirmed_participants', v_forda_confirmed,
      'participant_rate', case when v_forda_target > 0 then least(100, round((v_forda_confirmed::numeric / v_forda_target) * 100)::integer) else 0 end,
      'subsidy_disbursed', v_forda_disbursed
    ),
    'events', jsonb_build_object(
      'total_sub_events', v_sub_events_total,
      'stations_total', v_stations_total,
      'stations_ready', v_stations_ready,
      'station_ready_rate', case when v_stations_total > 0 then round((v_stations_ready::numeric / v_stations_total) * 100)::integer else 0 end,
      'tasks_total', v_tasks_total,
      'tasks_done', v_tasks_done,
      'avg_task_progress', v_tasks_avg
    ),
    'kpi_scorecard', jsonb_build_object(
      'total_indicators', v_kpi_total,
      'on_target_count', v_kpi_on_target,
      'weighted_achievement_pct', v_kpi_weighted_pct::float8,
      'by_sub_event', coalesce((
        select jsonb_agg(jsonb_build_object(
          'workspace_id', grp.workspace_id,
          'workspace_name', grp.workspace_name,
          'sub_event_id', grp.sub_event_id,
          'sub_event_name', grp.sub_event_name,
          'indicator_count', grp.indicator_count,
          'total_weight_pct', grp.total_weight_pct::float8,
          'weighted_achievement_pct', grp.weighted_achievement_pct::float8
        ) order by lower(grp.sub_event_name))
        from (
          select
            k.workspace_id,
            aw.name as workspace_name,
            k.sub_event_id,
            se.name as sub_event_name,
            count(*)::integer as indicator_count,
            coalesce(sum(k.weight_pct), 0) as total_weight_pct,
            case
              when coalesce(sum(k.weight_pct), 0) > 0 then
                round(
                  sum(least(100::numeric, (k.actual_value / k.target_value) * 100) * k.weight_pct)
                  / sum(k.weight_pct),
                  2
                )
              else round(avg(least(100::numeric, (k.actual_value / k.target_value) * 100)), 2)
            end as weighted_achievement_pct
          from private.accessible_workspaces_for(actor_id) aw
          join event_ops.sub_event_kpis k on k.workspace_id = aw.workspace_id
          join public.event_sub_events se on se.id = k.sub_event_id
          where aw.kind = 'ORGANISASI'
            and (private.has_full_event_scope(aw.position) or k.sub_event_id = aw.sub_event_id)
          group by k.workspace_id, aw.name, k.sub_event_id, se.name
        ) grp
      ), '[]'::jsonb)
    ),
    'qc_summary', jsonb_build_object(
      'total_items', v_qc_total,
      'layak_count', v_qc_layak,
      'rusak_ringan_count', v_qc_rusak_ringan,
      'tidak_layak_count', v_qc_tidak_layak
    ),
    'permits', jsonb_build_object(
      'total', v_permits_total,
      'issued', v_permits_issued,
      'issued_rate', case when v_permits_total > 0 then round((v_permits_issued::numeric / v_permits_total) * 100)::integer else 0 end
    ),
    'sponsors', jsonb_build_object(
      'total', v_sponsors_total,
      'completed', v_sponsors_done,
      'completion_rate', case when v_sponsors_total > 0 then round((v_sponsors_done::numeric / v_sponsors_total) * 100)::integer else 0 end
    ),
    'finance', case
      when v_can_finance then jsonb_build_object(
        'total_income', trim_scale(v_fin_income)::text,
        'total_outgoing', trim_scale(v_fin_outgoing)::text,
        'total_balance', trim_scale(v_fin_income - v_fin_outgoing)::text,
        'pending_approvals', v_fin_pending,
        'budgets_total_amount', trim_scale(v_fin_budget_amount)::text,
        'budgets_total_realized', trim_scale(v_fin_budget_realized)::text,
        'budget_utilization_rate', case when v_fin_budget_amount > 0 then round((v_fin_budget_realized / v_fin_budget_amount) * 100)::integer else 0 end
      )
      else null
    end
  );
end;
$$;

revoke all on function
  public.event_hub_detail(uuid, uuid),
  public.event_hub_write(uuid, uuid, text, jsonb, uuid),
  public.event_kpi_save(uuid, uuid, jsonb),
  public.event_qc_save(uuid, uuid, jsonb),
  public.org_performance_report()
  from public, anon, authenticated;

grant execute on function
  public.event_hub_detail(uuid, uuid),
  public.event_hub_write(uuid, uuid, text, jsonb, uuid),
  public.event_kpi_save(uuid, uuid, jsonb),
  public.event_qc_save(uuid, uuid, jsonb),
  public.org_performance_report()
  to authenticated;
