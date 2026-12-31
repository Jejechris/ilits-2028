-- ============================================================================
-- Migrasi 33 (Fase F / Wave 2):
--   1. `event_ops.field_zones`: Plotting wilayah geografis & switch Plan A/B.
--   2. `event_ops.mobilization_waves`: Tracker gelombang mobilisasi "Jalur Gaza"
--      dan armada Kereta Kelinci (Kerkil) / Bus.
--   3. `event_ops.contingency_playbooks`: Katalog skenario worst-case lapangan
--      siap baca offline (disinkronkan ke EventFieldSnapshot).
--   4. `meetings_ops.member_availability`: Matriks ketersediaan jam anggota
--      ("Kesibukan Bolo") Senin–Minggu 07:00–22:00 + heatmap slot paling kosong.
--
-- Invarian Keamanan & Performa:
-- - Seluruh 4 tabel baru: `enable row level security` + `revoke all from public, anon, authenticated`.
-- - Covering B-tree index pada SELURUH kolom & composite Foreign Key (`0 unindexed FK`).
-- - Seluruh RPC `public.*` menggunakan `SECURITY DEFINER` + `set search_path = public, pg_temp`.
-- ============================================================================

-- ============================================================================
-- 1. PLOTTING WILAYAH GEOGRAFIS & SWITCH PLAN A / PLAN B (`event_ops.field_zones`)
-- ============================================================================

create table if not exists event_ops.field_zones (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  sub_event_id uuid not null,
  zone_code text not null check (char_length(btrim(zone_code)) between 2 and 32),
  zone_name text not null check (char_length(btrim(zone_name)) between 2 and 140),
  plan_variant text not null default 'PLAN_A' check (plan_variant in ('PLAN_A', 'PLAN_B', 'PLAN_ALT')),
  is_active_plan boolean not null default true,
  departments text[] not null default '{}'::text[] check (cardinality(departments) <= 30),
  pic_profile_id uuid references public.profiles(id) on delete set null,
  pic_label text check (pic_label is null or char_length(btrim(pic_label)) <= 120),
  contingency_notes text check (contingency_notes is null or char_length(btrim(contingency_notes)) <= 1000),
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  foreign key (workspace_id, sub_event_id)
    references public.event_sub_events (workspace_id, id) on delete cascade
);

create index if not exists idx_field_zones_scope
  on event_ops.field_zones (workspace_id, sub_event_id, plan_variant, zone_code);
create index if not exists idx_field_zones_pic_profile_id
  on event_ops.field_zones (pic_profile_id);
create index if not exists idx_field_zones_updated_by
  on event_ops.field_zones (updated_by);

alter table event_ops.field_zones enable row level security;
revoke all on table event_ops.field_zones from public, anon, authenticated;

-- ============================================================================
-- 2. MOBILIZATION WAVE TRACKER — "JALUR GAZA" & KERKIL (`event_ops.mobilization_waves`)
-- ============================================================================

create table if not exists event_ops.mobilization_waves (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  sub_event_id uuid not null,
  wave_order integer not null check (wave_order between 1 and 200),
  corridor_side text not null default 'KANAN' check (corridor_side in ('KANAN', 'KIRI', 'TENGAH')),
  faculty_code text not null check (char_length(btrim(faculty_code)) between 2 and 32),
  department_count integer not null default 1 check (department_count between 1 and 50),
  origin_point text not null check (char_length(btrim(origin_point)) between 2 and 160),
  destination_point text not null check (char_length(btrim(destination_point)) between 2 and 160),
  transport_mode text not null default 'JALAN_KAKI' check (
    transport_mode in ('JALAN_KAKI', 'KERKIL', 'BUS', 'CAMPURAN')
  ),
  vehicle_units integer not null default 0 check (vehicle_units between 0 and 100),
  scheduled_start text check (scheduled_start is null or char_length(btrim(scheduled_start)) <= 32),
  scheduled_end text check (scheduled_end is null or char_length(btrim(scheduled_end)) <= 32),
  status text not null default 'BELUM_BERANGKAT' check (
    status in ('BELUM_BERANGKAT', 'DALAM_PERJALANAN', 'TIBA_DI_TUJUAN', 'TERHAMBAT')
  ),
  field_notes text check (field_notes is null or char_length(btrim(field_notes)) <= 500),
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  foreign key (workspace_id, sub_event_id)
    references public.event_sub_events (workspace_id, id) on delete cascade
);

create index if not exists idx_mobilization_waves_scope
  on event_ops.mobilization_waves (workspace_id, sub_event_id, wave_order, corridor_side);
create index if not exists idx_mobilization_waves_updated_by
  on event_ops.mobilization_waves (updated_by);

alter table event_ops.mobilization_waves enable row level security;
revoke all on table event_ops.mobilization_waves from public, anon, authenticated;

-- ============================================================================
-- 3. OFFLINE CONTINGENCY PLAYBOOK (`event_ops.contingency_playbooks`)
-- ============================================================================

create table if not exists event_ops.contingency_playbooks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  sub_event_id uuid not null,
  category text not null check (
    category in ('NARASUMBER', 'RUANGAN_LAB', 'MOBILISASI', 'LOGISTIK_ALAT', 'PESERTA_MEDIS', 'LAINNYA')
  ),
  trigger_scenario text not null check (char_length(btrim(trigger_scenario)) between 5 and 240),
  severity text not null default 'MEDIUM' check (severity in ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  owner_division text not null check (char_length(btrim(owner_division)) between 2 and 80),
  mitigation_steps text not null check (char_length(btrim(mitigation_steps)) between 5 and 2000),
  escalation_contact_role text check (
    escalation_contact_role is null or char_length(btrim(escalation_contact_role)) <= 120
  ),
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  foreign key (workspace_id, sub_event_id)
    references public.event_sub_events (workspace_id, id) on delete cascade
);

create index if not exists idx_contingency_playbooks_scope
  on event_ops.contingency_playbooks (workspace_id, sub_event_id, severity, category);
create index if not exists idx_contingency_playbooks_updated_by
  on event_ops.contingency_playbooks (updated_by);

alter table event_ops.contingency_playbooks enable row level security;
revoke all on table event_ops.contingency_playbooks from public, anon, authenticated;

-- ============================================================================
-- 4. MATRIKS KESIBUKAN BOLO (`meetings_ops.member_availability`)
-- ============================================================================

create table if not exists meetings_ops.member_availability (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  day_of_week smallint not null check (day_of_week between 1 and 7),
  hour_slot smallint not null check (hour_slot between 7 and 22),
  status text not null check (status in ('AKADEMIK', 'NON_AKADEMIK', 'FREE_TIME')),
  updated_at timestamptz not null default statement_timestamp(),
  unique (workspace_id, profile_id, day_of_week, hour_slot)
);

create index if not exists idx_member_availability_workspace_slot
  on meetings_ops.member_availability (workspace_id, day_of_week, hour_slot, status);
create index if not exists idx_member_availability_profile_id
  on meetings_ops.member_availability (profile_id);

alter table meetings_ops.member_availability enable row level security;
revoke all on table meetings_ops.member_availability from public, anon, authenticated;

-- ============================================================================
-- 5. PERBARUI `public.event_hub_detail` (MUAT ZONA, MOBILISASI, & PLAYBOOK)
-- ============================================================================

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
    'field_zones', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', z.id,
        'zone_code', z.zone_code,
        'zone_name', z.zone_name,
        'plan_variant', z.plan_variant,
        'is_active_plan', z.is_active_plan,
        'departments', coalesce(to_jsonb(z.departments), '[]'::jsonb),
        'pic_profile_id', z.pic_profile_id,
        'pic_label', coalesce(z.pic_label, case when z.pic_profile_id is not null then private.display_label(pp.full_name, pu.email) else null end),
        'contingency_notes', z.contingency_notes,
        'updated_by', private.display_label(up.full_name, uu.email),
        'updated_at', z.updated_at
      ) order by z.is_active_plan desc, z.plan_variant asc, lower(z.zone_code) asc, z.id)
      from event_ops.field_zones z
      left join auth.users pu on pu.id = z.pic_profile_id
      left join public.profiles pp on pp.id = z.pic_profile_id
      left join auth.users uu on uu.id = z.updated_by
      left join public.profiles up on up.id = z.updated_by
      where z.workspace_id = p_workspace and z.sub_event_id = p_event
    ), '[]'::jsonb),
    'mobilization_waves', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id,
        'wave_order', m.wave_order,
        'corridor_side', m.corridor_side,
        'faculty_code', m.faculty_code,
        'department_count', m.department_count,
        'origin_point', m.origin_point,
        'destination_point', m.destination_point,
        'transport_mode', m.transport_mode,
        'vehicle_units', m.vehicle_units,
        'scheduled_start', m.scheduled_start,
        'scheduled_end', m.scheduled_end,
        'status', m.status,
        'field_notes', m.field_notes,
        'updated_by', private.display_label(up.full_name, uu.email),
        'updated_at', m.updated_at
      ) order by m.wave_order asc, m.corridor_side asc, m.id)
      from event_ops.mobilization_waves m
      left join auth.users uu on uu.id = m.updated_by
      left join public.profiles up on up.id = m.updated_by
      where m.workspace_id = p_workspace and m.sub_event_id = p_event
    ), '[]'::jsonb),
    'contingency_playbooks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'category', c.category,
        'trigger_scenario', c.trigger_scenario,
        'severity', c.severity,
        'owner_division', c.owner_division,
        'mitigation_steps', c.mitigation_steps,
        'escalation_contact_role', c.escalation_contact_role,
        'updated_by', private.display_label(up.full_name, uu.email),
        'updated_at', c.updated_at
      ) order by
        case c.severity when 'CRITICAL' then 1 when 'HIGH' then 2 when 'MEDIUM' then 3 else 4 end,
        c.category asc,
        c.id)
      from event_ops.contingency_playbooks c
      left join auth.users uu on uu.id = c.updated_by
      left join public.profiles up on up.id = c.updated_by
      where c.workspace_id = p_workspace and c.sub_event_id = p_event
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

-- ============================================================================
-- 6. RPC ZONA WILAYAH & PLAN A/B (`public.event_field_zone_save`)
-- ============================================================================

create or replace function public.event_field_zone_save(p_workspace uuid, p_event uuid, p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  actor_position public.organization_position := event_ops.require_scope(p_workspace, p_event);
  v_action text := upper(btrim(coalesce(p_input->>'action', 'SAVE')));
  v_id uuid := null;
  v_zone_code text := upper(btrim(coalesce(p_input->>'zone_code', '')));
  v_zone_name text := btrim(coalesce(p_input->>'zone_name', ''));
  v_plan_variant text := upper(btrim(coalesce(p_input->>'plan_variant', 'PLAN_A')));
  v_is_active boolean := coalesce(lower(btrim(coalesce(p_input->>'is_active_plan', 'true'))) <> 'false', true);
  v_departments text[] := '{}'::text[];
  v_pic_id uuid := null;
  v_pic_label text := nullif(btrim(coalesce(p_input->>'pic_label', '')), '');
  v_notes text := nullif(btrim(coalesce(p_input->>'contingency_notes', '')), '');
  v_saved_id uuid;
begin
  if not private.can_manage_event(actor_position) then
    raise exception 'Pengelolaan wilayah & switch Plan A/B hanya tersedia untuk Kasubdiv/Wakasubdiv ke atas.' using errcode = '42501';
  end if;

  if p_input is null or jsonb_typeof(p_input) <> 'object' then
    raise exception 'Format data zona wilayah tidak valid.';
  end if;

  if v_action = 'ACTIVATE_PLAN' then
    if v_plan_variant not in ('PLAN_A', 'PLAN_B', 'PLAN_ALT') then
      raise exception 'Varian plan harus PLAN_A, PLAN_B, atau PLAN_ALT.';
    end if;
    update event_ops.field_zones
    set is_active_plan = (plan_variant = v_plan_variant),
        updated_by = auth.uid(),
        updated_at = statement_timestamp()
    where workspace_id = p_workspace and sub_event_id = p_event;
    return p_event;
  end if;

  if nullif(btrim(coalesce(p_input->>'id', '')), '') is not null then
    begin
      v_id := btrim(p_input->>'id')::uuid;
    exception when invalid_text_representation then
      raise exception 'ID zona wilayah tidak valid.';
    end;
  end if;

  if v_action = 'DELETE' then
    if v_id is null then
      raise exception 'ID zona wilayah wajib diisi untuk menghapus.';
    end if;
    delete from event_ops.field_zones
    where workspace_id = p_workspace and sub_event_id = p_event and id = v_id
    returning id into v_saved_id;
    if not found then
      raise exception 'Data zona wilayah tidak ditemukan.';
    end if;
    return v_saved_id;
  end if;

  if char_length(v_zone_code) not between 2 and 32 then
    raise exception 'Kode wilayah harus antara 2 dan 32 karakter (mis. WILAYAH-1).';
  end if;
  if char_length(v_zone_name) not between 2 and 140 then
    raise exception 'Nama zona wilayah harus antara 2 dan 140 karakter.';
  end if;
  if v_plan_variant not in ('PLAN_A', 'PLAN_B', 'PLAN_ALT') then
    raise exception 'Varian plan harus PLAN_A, PLAN_B, atau PLAN_ALT.';
  end if;
  if v_pic_label is not null and char_length(v_pic_label) > 120 then
    raise exception 'Label PIC zona maksimal 120 karakter.';
  end if;
  if v_notes is not null and char_length(v_notes) > 1000 then
    raise exception 'Catatan kontingensi zona maksimal 1000 karakter.';
  end if;

  if nullif(btrim(coalesce(p_input->>'pic_profile_id', '')), '') is not null then
    begin
      v_pic_id := btrim(p_input->>'pic_profile_id')::uuid;
    exception when invalid_text_representation then
      raise exception 'ID PIC zona tidak valid.';
    end;
  end if;

  if p_input ? 'departments' and p_input->'departments' is not null then
    if jsonb_typeof(p_input->'departments') = 'array' then
      select coalesce(array_agg(cleaned), '{}'::text[]) into v_departments
      from (
        select btrim(val) as cleaned
        from jsonb_array_elements_text(p_input->'departments') as t(val)
        where char_length(btrim(val)) between 1 and 120
      ) s;
      if cardinality(v_departments) > 30 then
        raise exception 'Daftar departemen dalam satu wilayah maksimal 30 item.';
      end if;
    elsif jsonb_typeof(p_input->'departments') <> 'null' then
      raise exception 'Format daftar departemen zona tidak valid.';
    end if;
  end if;

  if v_id is null then
    insert into event_ops.field_zones (
      workspace_id, sub_event_id, zone_code, zone_name, plan_variant,
      is_active_plan, departments, pic_profile_id, pic_label,
      contingency_notes, updated_by
    ) values (
      p_workspace, p_event, v_zone_code, v_zone_name, v_plan_variant,
      v_is_active, v_departments, v_pic_id, v_pic_label,
      v_notes, auth.uid()
    )
    returning id into v_saved_id;
  else
    update event_ops.field_zones
    set zone_code = v_zone_code,
        zone_name = v_zone_name,
        plan_variant = v_plan_variant,
        is_active_plan = v_is_active,
        departments = v_departments,
        pic_profile_id = v_pic_id,
        pic_label = v_pic_label,
        contingency_notes = v_notes,
        updated_by = auth.uid(),
        updated_at = statement_timestamp()
    where workspace_id = p_workspace and sub_event_id = p_event and id = v_id
    returning id into v_saved_id;
    if not found then
      raise exception 'Data zona wilayah tidak ditemukan.';
    end if;
  end if;

  return v_saved_id;
end;
$$;

-- ============================================================================
-- 7. RPC GELOMBANG MOBILISASI "JALUR GAZA" (`public.event_mobilization_save`)
-- ============================================================================

create or replace function public.event_mobilization_save(p_workspace uuid, p_event uuid, p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  actor_position public.organization_position := event_ops.require_scope(p_workspace, p_event);
  v_action text := upper(btrim(coalesce(p_input->>'action', 'SAVE')));
  v_id uuid := null;
  v_wave_order integer := 1;
  v_corridor text := upper(btrim(coalesce(p_input->>'corridor_side', 'KANAN')));
  v_faculty text := upper(btrim(coalesce(p_input->>'faculty_code', '')));
  v_dept_count integer := 1;
  v_origin text := btrim(coalesce(p_input->>'origin_point', ''));
  v_dest text := btrim(coalesce(p_input->>'destination_point', ''));
  v_transport text := upper(btrim(coalesce(p_input->>'transport_mode', 'JALAN_KAKI')));
  v_units integer := 0;
  v_start text := nullif(btrim(coalesce(p_input->>'scheduled_start', '')), '');
  v_end text := nullif(btrim(coalesce(p_input->>'scheduled_end', '')), '');
  v_status text := upper(btrim(coalesce(p_input->>'status', 'BELUM_BERANGKAT')));
  v_notes text := nullif(btrim(coalesce(p_input->>'field_notes', '')), '');
  v_saved_id uuid;
begin
  if p_input is null or jsonb_typeof(p_input) <> 'object' then
    raise exception 'Format data gelombang mobilisasi tidak valid.';
  end if;

  if nullif(btrim(coalesce(p_input->>'id', '')), '') is not null then
    begin
      v_id := btrim(p_input->>'id')::uuid;
    exception when invalid_text_representation then
      raise exception 'ID gelombang mobilisasi tidak valid.';
    end;
  end if;

  -- Seluruh panitia dalam cakupan sub-event boleh memperbarui status gelombang langsung dari lapangan
  if v_action = 'UPDATE_STATUS' then
    if v_id is null then
      raise exception 'ID gelombang wajib diisi untuk memperbarui status.';
    end if;
    if v_status not in ('BELUM_BERANGKAT', 'DALAM_PERJALANAN', 'TIBA_DI_TUJUAN', 'TERHAMBAT') then
      raise exception 'Status gelombang mobilisasi tidak valid.';
    end if;
    if v_notes is not null and char_length(v_notes) > 500 then
      raise exception 'Catatan lapangan maksimal 500 karakter.';
    end if;

    update event_ops.mobilization_waves
    set status = v_status,
        field_notes = coalesce(v_notes, field_notes),
        updated_by = auth.uid(),
        updated_at = statement_timestamp()
    where workspace_id = p_workspace and sub_event_id = p_event and id = v_id
    returning id into v_saved_id;
    if not found then
      raise exception 'Gelombang mobilisasi tidak ditemukan.';
    end if;
    return v_saved_id;
  end if;

  -- Buat / edit struktur atau hapus gelombang khusus Kasubdiv/Wakasubdiv ke atas
  if not private.can_manage_event(actor_position) then
    raise exception 'Pembuatan dan penghapusan jadwal gelombang mobilisasi hanya tersedia untuk Kasubdiv/Wakasubdiv ke atas.' using errcode = '42501';
  end if;

  if v_action = 'DELETE' then
    if v_id is null then
      raise exception 'ID gelombang mobilisasi wajib diisi untuk menghapus.';
    end if;
    delete from event_ops.mobilization_waves
    where workspace_id = p_workspace and sub_event_id = p_event and id = v_id
    returning id into v_saved_id;
    if not found then
      raise exception 'Gelombang mobilisasi tidak ditemukan.';
    end if;
    return v_saved_id;
  end if;

  begin
    v_wave_order := coalesce(nullif(btrim(coalesce(p_input->>'wave_order', '')), ''), '1')::integer;
    v_dept_count := coalesce(nullif(btrim(coalesce(p_input->>'department_count', '')), ''), '1')::integer;
    v_units := coalesce(nullif(btrim(coalesce(p_input->>'vehicle_units', '')), ''), '0')::integer;
  exception when others then
    raise exception 'Urutan gelombang, jumlah departemen, dan jumlah armada harus berupa angka bulat.';
  end;

  if v_wave_order not between 1 and 200 then
    raise exception 'Urutan gelombang harus antara 1 dan 200.';
  end if;
  if v_corridor not in ('KANAN', 'KIRI', 'TENGAH') then
    raise exception 'Sisi koridor harus KANAN, KIRI, atau TENGAH.';
  end if;
  if char_length(v_faculty) not between 2 and 32 then
    raise exception 'Kode fakultas harus antara 2 dan 32 karakter.';
  end if;
  if v_dept_count not between 1 and 50 then
    raise exception 'Jumlah departemen dalam gelombang harus antara 1 dan 50.';
  end if;
  if char_length(v_origin) not between 2 and 160 then
    raise exception 'Titik keberangkatan harus antara 2 dan 160 karakter.';
  end if;
  if char_length(v_dest) not between 2 and 160 then
    raise exception 'Titik tujuan harus antara 2 dan 160 karakter.';
  end if;
  if v_transport not in ('JALAN_KAKI', 'KERKIL', 'BUS', 'CAMPURAN') then
    raise exception 'Moda transportasi mobilisasi tidak valid.';
  end if;
  if v_units not between 0 and 100 then
    raise exception 'Jumlah armada harus antara 0 dan 100 unit.';
  end if;
  if v_start is not null and char_length(v_start) > 32 then
    raise exception 'Waktu mulai maksimal 32 karakter.';
  end if;
  if v_end is not null and char_length(v_end) > 32 then
    raise exception 'Waktu selesai maksimal 32 karakter.';
  end if;
  if v_status not in ('BELUM_BERANGKAT', 'DALAM_PERJALANAN', 'TIBA_DI_TUJUAN', 'TERHAMBAT') then
    raise exception 'Status gelombang mobilisasi tidak valid.';
  end if;
  if v_notes is not null and char_length(v_notes) > 500 then
    raise exception 'Catatan lapangan maksimal 500 karakter.';
  end if;

  if v_id is null then
    insert into event_ops.mobilization_waves (
      workspace_id, sub_event_id, wave_order, corridor_side, faculty_code,
      department_count, origin_point, destination_point, transport_mode,
      vehicle_units, scheduled_start, scheduled_end, status, field_notes, updated_by
    ) values (
      p_workspace, p_event, v_wave_order, v_corridor, v_faculty,
      v_dept_count, v_origin, v_dest, v_transport,
      v_units, v_start, v_end, v_status, v_notes, auth.uid()
    )
    returning id into v_saved_id;
  else
    update event_ops.mobilization_waves
    set wave_order = v_wave_order,
        corridor_side = v_corridor,
        faculty_code = v_faculty,
        department_count = v_dept_count,
        origin_point = v_origin,
        destination_point = v_dest,
        transport_mode = v_transport,
        vehicle_units = v_units,
        scheduled_start = v_start,
        scheduled_end = v_end,
        status = v_status,
        field_notes = v_notes,
        updated_by = auth.uid(),
        updated_at = statement_timestamp()
    where workspace_id = p_workspace and sub_event_id = p_event and id = v_id
    returning id into v_saved_id;
    if not found then
      raise exception 'Gelombang mobilisasi tidak ditemukan.';
    end if;
  end if;

  return v_saved_id;
end;
$$;

-- ============================================================================
-- 8. RPC OFFLINE CONTINGENCY PLAYBOOK (`public.event_playbook_save`)
-- ============================================================================

create or replace function public.event_playbook_save(p_workspace uuid, p_event uuid, p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  actor_position public.organization_position := event_ops.require_scope(p_workspace, p_event);
  v_action text := upper(btrim(coalesce(p_input->>'action', 'SAVE')));
  v_id uuid := null;
  v_category text := upper(btrim(coalesce(p_input->>'category', 'LAINNYA')));
  v_trigger text := btrim(coalesce(p_input->>'trigger_scenario', ''));
  v_severity text := upper(btrim(coalesce(p_input->>'severity', 'MEDIUM')));
  v_owner text := btrim(coalesce(p_input->>'owner_division', ''));
  v_steps text := btrim(coalesce(p_input->>'mitigation_steps', ''));
  v_escalation text := nullif(btrim(coalesce(p_input->>'escalation_contact_role', '')), '');
  v_saved_id uuid;
begin
  if not private.can_manage_event(actor_position) then
    raise exception 'Pengelolaan playbook darurat lapangan hanya tersedia untuk Kasubdiv/Wakasubdiv ke atas.' using errcode = '42501';
  end if;

  if p_input is null or jsonb_typeof(p_input) <> 'object' then
    raise exception 'Format data playbook darurat tidak valid.';
  end if;

  if nullif(btrim(coalesce(p_input->>'id', '')), '') is not null then
    begin
      v_id := btrim(p_input->>'id')::uuid;
    exception when invalid_text_representation then
      raise exception 'ID playbook darurat tidak valid.';
    end;
  end if;

  if v_action = 'DELETE' then
    if v_id is null then
      raise exception 'ID playbook wajib diisi untuk menghapus.';
    end if;
    delete from event_ops.contingency_playbooks
    where workspace_id = p_workspace and sub_event_id = p_event and id = v_id
    returning id into v_saved_id;
    if not found then
      raise exception 'Playbook darurat tidak ditemukan.';
    end if;
    return v_saved_id;
  end if;

  if v_category not in ('NARASUMBER', 'RUANGAN_LAB', 'MOBILISASI', 'LOGISTIK_ALAT', 'PESERTA_MEDIS', 'LAINNYA') then
    raise exception 'Kategori skenario darurat tidak valid.';
  end if;
  if char_length(v_trigger) not between 5 and 240 then
    raise exception 'Skenario pemicu harus antara 5 dan 240 karakter.';
  end if;
  if v_severity not in ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL') then
    raise exception 'Tingkat keparahan harus LOW, MEDIUM, HIGH, atau CRITICAL.';
  end if;
  if char_length(v_owner) not between 2 and 80 then
    raise exception 'Divisi penanggung jawab harus antara 2 dan 80 karakter.';
  end if;
  if char_length(v_steps) not between 5 and 2000 then
    raise exception 'Langkah mitigasi harus antara 5 dan 2000 karakter.';
  end if;
  if v_escalation is not null and char_length(v_escalation) > 120 then
    raise exception 'Jabatan eskalasi maksimal 120 karakter.';
  end if;

  if v_id is null then
    insert into event_ops.contingency_playbooks (
      workspace_id, sub_event_id, category, trigger_scenario, severity,
      owner_division, mitigation_steps, escalation_contact_role, updated_by
    ) values (
      p_workspace, p_event, v_category, v_trigger, v_severity,
      v_owner, v_steps, v_escalation, auth.uid()
    )
    returning id into v_saved_id;
  else
    update event_ops.contingency_playbooks
    set category = v_category,
        trigger_scenario = v_trigger,
        severity = v_severity,
        owner_division = v_owner,
        mitigation_steps = v_steps,
        escalation_contact_role = v_escalation,
        updated_by = auth.uid(),
        updated_at = statement_timestamp()
    where workspace_id = p_workspace and sub_event_id = p_event and id = v_id
    returning id into v_saved_id;
    if not found then
      raise exception 'Playbook darurat tidak ditemukan.';
    end if;
  end if;

  return v_saved_id;
end;
$$;

-- ============================================================================
-- 9. RPC MATRIKS KESIBUKAN BOLO (`meeting_availability_matrix` & `_save`)
-- ============================================================================

create or replace function public.meeting_availability_matrix(p_workspace uuid default null)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  v_active_ws uuid;
  v_active_pos public.organization_position;
  v_can_heatmap boolean := false;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  if p_workspace is not null then
    select aw.workspace_id, aw.position
    into v_active_ws, v_active_pos
    from private.accessible_workspaces_for(actor_id) aw
    where aw.kind = 'ORGANISASI' and aw.workspace_id = p_workspace
    limit 1;

    if v_active_ws is null then
      raise exception 'Anda tidak memiliki akses ke workspace tersebut.' using errcode = '42501';
    end if;
  else
    select aw.workspace_id, aw.position
    into v_active_ws, v_active_pos
    from private.accessible_workspaces_for(actor_id) aw
    where aw.kind = 'ORGANISASI'
    order by
      case aw.unit_type when 'EXECUTIVE' then 1 when 'DIVISION' then 2 when 'SUB_DIVISION' then 3 else 4 end,
      lower(aw.name),
      aw.workspace_id
    limit 1;
  end if;

  if v_active_ws is null then
    return jsonb_build_object(
      'active_workspace_id', null,
      'can_view_heatmap', false,
      'workspaces', '[]'::jsonb,
      'my_slots', '[]'::jsonb,
      'respondent_count', 0,
      'respondents', '[]'::jsonb,
      'heatmap', '[]'::jsonb
    );
  end if;

  v_can_heatmap := private.can_manage_event(v_active_pos);

  return jsonb_build_object(
    'active_workspace_id', v_active_ws,
    'can_view_heatmap', v_can_heatmap,
    'workspaces', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', aw.workspace_id,
        'name', aw.name,
        'unit_type', aw.unit_type,
        'position', aw.position,
        'can_view_heatmap', private.can_manage_event(aw.position)
      ) order by
        case aw.unit_type when 'EXECUTIVE' then 1 when 'DIVISION' then 2 when 'SUB_DIVISION' then 3 else 4 end,
        lower(aw.name),
        aw.workspace_id
      )
      from private.accessible_workspaces_for(actor_id) aw
      where aw.kind = 'ORGANISASI'
    ), '[]'::jsonb),
    'my_slots', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day_of_week', ma.day_of_week,
        'hour_slot', ma.hour_slot,
        'status', ma.status
      ) order by ma.day_of_week, ma.hour_slot)
      from meetings_ops.member_availability ma
      where ma.workspace_id = v_active_ws
        and ma.profile_id = actor_id
    ), '[]'::jsonb),
    'respondent_count', case
      when v_can_heatmap then (
        select count(distinct ma.profile_id)::integer
        from meetings_ops.member_availability ma
        where ma.workspace_id = v_active_ws
      )
      else 0
    end,
    'respondents', case
      when v_can_heatmap then coalesce((
        select jsonb_agg(jsonb_build_object(
          'profile_id', r.profile_id,
          'name', private.display_label(p.full_name, u.email),
          'free_slots', r.free_slots,
          'busy_slots', r.busy_slots
        ) order by lower(private.display_label(p.full_name, u.email)), r.profile_id)
        from (
          select
            ma.profile_id,
            count(*) filter (where ma.status = 'FREE_TIME')::integer as free_slots,
            count(*) filter (where ma.status in ('AKADEMIK', 'NON_AKADEMIK'))::integer as busy_slots
          from meetings_ops.member_availability ma
          where ma.workspace_id = v_active_ws
          group by ma.profile_id
        ) r
        join auth.users u on u.id = r.profile_id
        left join public.profiles p on p.id = r.profile_id
      ), '[]'::jsonb)
      else '[]'::jsonb
    end,
    'heatmap', case
      when v_can_heatmap then coalesce((
        select jsonb_agg(jsonb_build_object(
          'day_of_week', h.day_of_week,
          'hour_slot', h.hour_slot,
          'free_count', h.free_count,
          'akademik_count', h.akademik_count,
          'non_akademik_count', h.non_akademik_count,
          'total_filled', h.total_filled
        ) order by h.day_of_week, h.hour_slot)
        from (
          select
            ma.day_of_week,
            ma.hour_slot,
            count(*) filter (where ma.status = 'FREE_TIME')::integer as free_count,
            count(*) filter (where ma.status = 'AKADEMIK')::integer as akademik_count,
            count(*) filter (where ma.status = 'NON_AKADEMIK')::integer as non_akademik_count,
            count(*)::integer as total_filled
          from meetings_ops.member_availability ma
          where ma.workspace_id = v_active_ws
          group by ma.day_of_week, ma.hour_slot
        ) h
      ), '[]'::jsonb)
      else '[]'::jsonb
    end
  );
end;
$$;

create or replace function public.meeting_availability_save(p_workspace uuid, p_slots jsonb)
returns integer
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  v_elem jsonb;
  v_day smallint;
  v_hour smallint;
  v_status text;
  v_saved_count integer := 0;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  if p_workspace is null then
    raise exception 'Workspace wajib dipilih untuk menyimpan jadwal ketersediaan.';
  end if;

  if not exists (
    select 1
    from private.accessible_workspaces_for(actor_id) aw
    where aw.kind = 'ORGANISASI' and aw.workspace_id = p_workspace
  ) then
    raise exception 'Anda tidak terdaftar pada unit organisasi tersebut.' using errcode = '42501';
  end if;

  if p_slots is null or jsonb_typeof(p_slots) <> 'array' then
    raise exception 'Format daftar slot kesibukan tidak valid.';
  end if;

  if jsonb_array_length(p_slots) > 112 then
    raise exception 'Jumlah slot maksimal 112 (7 hari x 16 slot jam).';
  end if;

  -- Pastikan profil pengguna ada sebelum menulis FK `profile_id`
  insert into public.profiles (id)
  values (actor_id)
  on conflict (id) do nothing;

  for v_elem in select * from jsonb_array_elements(p_slots)
  loop
    if jsonb_typeof(v_elem) <> 'object' then
      raise exception 'Setiap item slot kesibukan harus berupa objek.';
    end if;

    begin
      v_day := (v_elem->>'day_of_week')::smallint;
      v_hour := (v_elem->>'hour_slot')::smallint;
    exception when others then
      raise exception 'Hari (1–7) dan jam (7–22) harus berupa angka bulat.';
    end;

    if v_day not between 1 and 7 or v_hour not between 7 and 22 then
      raise exception 'Rentang slot wajib Senin–Minggu (1–7) dan pukul 07:00–22:00.';
    end if;

    v_status := upper(btrim(coalesce(v_elem->>'status', '')));
    if v_status = 'CLEAR' or v_status = '' then
      delete from meetings_ops.member_availability
      where workspace_id = p_workspace
        and profile_id = actor_id
        and day_of_week = v_day
        and hour_slot = v_hour;
    elsif v_status in ('AKADEMIK', 'NON_AKADEMIK', 'FREE_TIME') then
      insert into meetings_ops.member_availability (
        workspace_id, profile_id, day_of_week, hour_slot, status, updated_at
      ) values (
        p_workspace, actor_id, v_day, v_hour, v_status, statement_timestamp()
      )
      on conflict (workspace_id, profile_id, day_of_week, hour_slot)
      do update set
        status = excluded.status,
        updated_at = statement_timestamp();
      v_saved_count := v_saved_count + 1;
    else
      raise exception 'Status slot kesibukan harus AKADEMIK, NON_AKADEMIK, FREE_TIME, atau CLEAR.';
    end if;
  end loop;

  return v_saved_count;
end;
$$;

revoke all on function
  public.event_hub_detail(uuid, uuid),
  public.event_field_zone_save(uuid, uuid, jsonb),
  public.event_mobilization_save(uuid, uuid, jsonb),
  public.event_playbook_save(uuid, uuid, jsonb),
  public.meeting_availability_matrix(uuid),
  public.meeting_availability_save(uuid, jsonb)
  from public, anon, authenticated;

grant execute on function
  public.event_hub_detail(uuid, uuid),
  public.event_field_zone_save(uuid, uuid, jsonb),
  public.event_mobilization_save(uuid, uuid, jsonb),
  public.event_playbook_save(uuid, uuid, jsonb),
  public.meeting_availability_matrix(uuid),
  public.meeting_availability_save(uuid, jsonb)
  to authenticated;
