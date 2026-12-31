-- ============================================================================
-- Migrasi 29 (Fase B): Matriks Alokasi Ruangan/Lab 39 Departemen & Direktori
--                      Stakeholder / Readiness Asistensi HMD & BEM-F
--
-- Cakupan:
-- 1. `ops_core.venue_allocations`:
--    - Matriks ruang utama/cadangan per fakultas & departemen untuk sub-event
--      (START_POINT, ODL, TCP, SAFARI_FACULTY, END_POINT, MUSHOLLA, RUANG_PANITIA),
--      termasuk kriteria akses lab, APD/PPE, SOP lab, dan status survei.
-- 2. `ops_core.stakeholder_directory`:
--    - Direktori Dekan, Dosen ODL, Perwakilan HMD, dan BEM-F (nama lengkap +
--      gelar resmi untuk persuratan/sertifikat, tanpa PII sensitif berlebih).
-- 3. `ops_core.assistance_sessions`:
--    - Readiness asistensi HMD/BEM-F dengan checklist kuorum wajib minimal
--      1 Staffli + 5 PIC lintas sub-event (PR, ODL, TCP, SP/EP, Safari Faculty),
--      tautan PPT Canva & notulensi Google Docs/Drive.
-- 4. Keamanan & Performa:
--    - RLS aktif penuh + `revoke all` dari public/anon/authenticated.
--    - Covering index pada SELURUH kolom Foreign Key (`0 unindexed FK`).
--    - Seluruh baca/tulis lewat RPC `SECURITY DEFINER` (`set search_path = public, pg_temp`):
--      `public.ops_overview`, `public.ops_venue_save`, `public.ops_assistance_save`,
--      dan pembaruan `public.handoff_snapshot` untuk Paket Estafet 2029.
-- ============================================================================

-- 1. Tabel Matriks Alokasi Ruangan & Kriteria Lab
create table if not exists ops_core.venue_allocations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  faculty_code text not null check (char_length(btrim(faculty_code)) between 2 and 32),
  department_name text not null check (char_length(btrim(department_name)) between 2 and 140),
  sub_event_type text not null check (
    sub_event_type in (
      'START_POINT',
      'ODL',
      'TCP',
      'SAFARI_FACULTY',
      'END_POINT',
      'MUSHOLLA',
      'RUANG_PANITIA'
    )
  ),
  primary_room text not null check (char_length(btrim(primary_room)) between 1 and 160),
  backup_room text check (backup_room is null or char_length(btrim(backup_room)) <= 160),
  capacity integer not null default 0 check (capacity between 0 and 20000),
  can_enter_lab boolean not null default false,
  requires_ppe boolean not null default false,
  lab_sop_notes text check (lab_sop_notes is null or char_length(btrim(lab_sop_notes)) <= 1000),
  survey_status text not null default 'BELUM_SURVEY' check (
    survey_status in ('BELUM_SURVEY', 'PERLU_SURVEY', 'TERSURVEY', 'FIKSASI')
  ),
  surveyed_at timestamptz,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp()
);

create index if not exists idx_venue_allocations_ws_faculty_dept
  on ops_core.venue_allocations (workspace_id, faculty_code, department_name);
create index if not exists idx_venue_allocations_updated_by
  on ops_core.venue_allocations (updated_by);

alter table ops_core.venue_allocations enable row level security;
revoke all on table ops_core.venue_allocations from public, anon, authenticated;

-- 2. Tabel Direktori Stakeholder (Dekan, Dosen ODL, Perwakilan HMD & BEM-F)
create table if not exists ops_core.stakeholder_directory (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  role_type text not null check (
    role_type in ('DEKAN', 'DOSEN_ODL', 'PERWAKILAN_HMD', 'PERWAKILAN_BEMF')
  ),
  full_name_with_title text not null check (char_length(btrim(full_name_with_title)) between 2 and 180),
  faculty_code text not null check (char_length(btrim(faculty_code)) between 2 and 32),
  department_or_org text not null check (char_length(btrim(department_or_org)) between 2 and 140),
  sub_event_type text not null default 'SAFARI_FACULTY' check (
    sub_event_type in ('START_POINT', 'ODL', 'TCP', 'SAFARI_FACULTY', 'END_POINT', 'UMUM')
  ),
  confirmation_status text not null default 'BELUM_DIHUBUNGI' check (
    confirmation_status in ('BELUM_DIHUBUNGI', 'DIHUBUNGI', 'TERKONFIRMASI', 'BERHALANGAN')
  ),
  notes text check (notes is null or char_length(btrim(notes)) <= 500),
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp()
);

create index if not exists idx_stakeholder_directory_ws_faculty
  on ops_core.stakeholder_directory (workspace_id, faculty_code, role_type);
create index if not exists idx_stakeholder_directory_updated_by
  on ops_core.stakeholder_directory (updated_by);

alter table ops_core.stakeholder_directory enable row level security;
revoke all on table ops_core.stakeholder_directory from public, anon, authenticated;

-- 3. Tabel Readiness Sesi Asistensi HMD / BEM-F
create table if not exists ops_core.assistance_sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  stakeholder_id uuid references ops_core.stakeholder_directory(id) on delete set null,
  organization_name text not null check (char_length(btrim(organization_name)) between 2 and 140),
  faculty_code text not null check (char_length(btrim(faculty_code)) between 2 and 32),
  scheduled_at timestamptz,
  mode text not null default 'OFFLINE' check (mode in ('ONLINE', 'OFFLINE')),
  location_or_link text check (location_or_link is null or char_length(btrim(location_or_link)) <= 500),
  staffli_joined boolean not null default false,
  pic_pr_joined boolean not null default false,
  pic_odl_joined boolean not null default false,
  pic_tcp_joined boolean not null default false,
  pic_spep_joined boolean not null default false,
  pic_sf_joined boolean not null default false,
  ppt_canva_url text check (
    ppt_canva_url is null
    or (
      char_length(ppt_canva_url) <= 500
      and ppt_canva_url ~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
    )
  ),
  minutes_doc_url text check (
    minutes_doc_url is null
    or (
      char_length(minutes_doc_url) <= 500
      and minutes_doc_url ~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
    )
  ),
  status text not null default 'BELUM' check (status in ('BELUM', 'TERJADWAL', 'SELESAI')),
  notes text check (notes is null or char_length(btrim(notes)) <= 1000),
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp()
);

create index if not exists idx_assistance_sessions_workspace_id
  on ops_core.assistance_sessions (workspace_id, status, scheduled_at nulls last);
create index if not exists idx_assistance_sessions_stakeholder_id
  on ops_core.assistance_sessions (stakeholder_id);
create index if not exists idx_assistance_sessions_updated_by
  on ops_core.assistance_sessions (updated_by);

alter table ops_core.assistance_sessions enable row level security;
revoke all on table ops_core.assistance_sessions from public, anon, authenticated;

-- 4. Perluas `public.ops_overview` untuk memuat Matriks Ruangan/Lab, Stakeholder, & Asistensi
create or replace function public.ops_overview(p_workspace uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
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
        'province_code', f.province_code,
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
    'venues', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id,
        'faculty_code', v.faculty_code,
        'department_name', v.department_name,
        'sub_event_type', v.sub_event_type,
        'primary_room', v.primary_room,
        'backup_room', v.backup_room,
        'capacity', v.capacity,
        'can_enter_lab', v.can_enter_lab,
        'requires_ppe', v.requires_ppe,
        'lab_sop_notes', v.lab_sop_notes,
        'survey_status', v.survey_status,
        'surveyed_at', v.surveyed_at,
        'updated_by', private.display_label(acc_prof.full_name, account.email),
        'updated_at', v.updated_at
      ) order by v.faculty_code, lower(v.department_name), v.sub_event_type, v.id)
      from ops_core.venue_allocations v
      left join auth.users account on account.id = v.updated_by
      left join public.profiles acc_prof on acc_prof.id = v.updated_by
      where v.workspace_id = p_workspace
    ), '[]'::jsonb),
    'stakeholders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', st.id,
        'role_type', st.role_type,
        'full_name_with_title', st.full_name_with_title,
        'faculty_code', st.faculty_code,
        'department_or_org', st.department_or_org,
        'sub_event_type', st.sub_event_type,
        'confirmation_status', st.confirmation_status,
        'notes', st.notes,
        'updated_by', private.display_label(acc_prof.full_name, account.email),
        'updated_at', st.updated_at
      ) order by st.faculty_code, st.role_type, lower(st.full_name_with_title), st.id)
      from ops_core.stakeholder_directory st
      left join auth.users account on account.id = st.updated_by
      left join public.profiles acc_prof on acc_prof.id = st.updated_by
      where st.workspace_id = p_workspace
    ), '[]'::jsonb),
    'assistance_sessions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id,
        'stakeholder_id', a.stakeholder_id,
        'stakeholder_name', st.full_name_with_title,
        'organization_name', a.organization_name,
        'faculty_code', a.faculty_code,
        'scheduled_at', a.scheduled_at,
        'mode', a.mode,
        'location_or_link', a.location_or_link,
        'staffli_joined', a.staffli_joined,
        'pic_pr_joined', a.pic_pr_joined,
        'pic_odl_joined', a.pic_odl_joined,
        'pic_tcp_joined', a.pic_tcp_joined,
        'pic_spep_joined', a.pic_spep_joined,
        'pic_sf_joined', a.pic_sf_joined,
        'quorum_met', (
          a.staffli_joined
          and a.pic_pr_joined
          and a.pic_odl_joined
          and a.pic_tcp_joined
          and a.pic_spep_joined
          and a.pic_sf_joined
        ),
        'joined_pic_count', (
          (case when a.pic_pr_joined then 1 else 0 end)
          + (case when a.pic_odl_joined then 1 else 0 end)
          + (case when a.pic_tcp_joined then 1 else 0 end)
          + (case when a.pic_spep_joined then 1 else 0 end)
          + (case when a.pic_sf_joined then 1 else 0 end)
        ),
        'ppt_canva_url', a.ppt_canva_url,
        'minutes_doc_url', a.minutes_doc_url,
        'status', a.status,
        'notes', a.notes,
        'updated_by', private.display_label(acc_prof.full_name, account.email),
        'updated_at', a.updated_at
      ) order by
        case a.status when 'BELUM' then 1 when 'TERJADWAL' then 2 when 'SELESAI' then 3 end,
        a.scheduled_at nulls last,
        lower(a.organization_name),
        a.id
      )
      from ops_core.assistance_sessions a
      left join ops_core.stakeholder_directory st on st.id = a.stakeholder_id
      left join auth.users account on account.id = a.updated_by
      left join public.profiles acc_prof on acc_prof.id = a.updated_by
      where a.workspace_id = p_workspace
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
          full_scope
          or e.id = actor_row.actor_sub_event
        )
    ), '[]'::jsonb)
  );
end;
$$;

-- 5. RPC Simpan / Hapus Matriks Alokasi Ruangan & Lab (`public.ops_venue_save`)
create or replace function public.ops_venue_save(p_workspace uuid, p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  actor_row record;
  v_action text := upper(btrim(coalesce(p_input->>'action', 'SAVE')));
  v_id uuid := null;
  v_faculty text := upper(btrim(coalesce(p_input->>'faculty_code', '')));
  v_dept text := btrim(coalesce(p_input->>'department_name', ''));
  v_sub_event_type text := upper(btrim(coalesce(p_input->>'sub_event_type', 'SAFARI_FACULTY')));
  v_primary_room text := btrim(coalesce(p_input->>'primary_room', ''));
  v_backup_room text := nullif(btrim(coalesce(p_input->>'backup_room', '')), '');
  v_capacity_raw text := nullif(btrim(coalesce(p_input->>'capacity', '')), '');
  v_capacity integer := 0;
  v_can_enter_lab boolean := coalesce(lower(btrim(coalesce(p_input->>'can_enter_lab', 'false'))) = 'true', false);
  v_requires_ppe boolean := coalesce(lower(btrim(coalesce(p_input->>'requires_ppe', 'false'))) = 'true', false);
  v_lab_sop text := nullif(btrim(coalesce(p_input->>'lab_sop_notes', '')), '');
  v_survey_status text := upper(btrim(coalesce(p_input->>'survey_status', 'BELUM_SURVEY')));
  v_surveyed_raw text := nullif(btrim(coalesce(p_input->>'surveyed_at', '')), '');
  v_surveyed_at timestamptz := null;
  v_saved_id uuid;
begin
  select * into actor_row from ops_core.require_member(p_workspace);

  if p_input is null or jsonb_typeof(p_input) <> 'object' then
    raise exception 'Format data alokasi ruangan tidak valid.';
  end if;

  if nullif(btrim(coalesce(p_input->>'id', '')), '') is not null then
    begin
      v_id := btrim(p_input->>'id')::uuid;
    exception when invalid_text_representation then
      raise exception 'ID alokasi ruangan tidak valid.';
    end;
  end if;

  if v_action = 'DELETE' then
    if not private.is_org_admin_position(actor_row.actor_position) then
      raise exception 'Hanya PO, BPH, Kadiv, atau Wakadiv yang dapat menghapus data ruangan.' using errcode = '42501';
    end if;
    if v_id is null then
      raise exception 'ID alokasi ruangan wajib diisi untuk menghapus.';
    end if;
    delete from ops_core.venue_allocations
    where workspace_id = p_workspace and id = v_id
    returning id into v_saved_id;
    if not found then
      raise exception 'Data alokasi ruangan tidak ditemukan.';
    end if;
    return v_saved_id;
  end if;

  if not private.has_full_event_scope(actor_row.actor_position) then
    raise exception 'Hanya jabatan Staff Ahli ke atas yang dapat mengelola matriks ruangan.' using errcode = '42501';
  end if;

  if char_length(v_faculty) not between 2 and 32 then
    raise exception 'Kode fakultas harus antara 2 dan 32 karakter.';
  end if;
  if char_length(v_dept) not between 2 and 140 then
    raise exception 'Nama departemen harus antara 2 dan 140 karakter.';
  end if;
  if v_sub_event_type not in (
    'START_POINT', 'ODL', 'TCP', 'SAFARI_FACULTY', 'END_POINT', 'MUSHOLLA', 'RUANG_PANITIA'
  ) then
    raise exception 'Jenis sub-event ruangan tidak valid.';
  end if;
  if char_length(v_primary_room) not between 1 and 160 then
    raise exception 'Nama ruangan utama harus antara 1 dan 160 karakter.';
  end if;
  if v_backup_room is not null and char_length(v_backup_room) > 160 then
    raise exception 'Nama ruangan cadangan maksimal 160 karakter.';
  end if;
  if v_capacity_raw is not null then
    if v_capacity_raw !~ '^[0-9]{1,5}$' then
      raise exception 'Kapasitas ruangan harus berupa angka bulat positif.';
    end if;
    v_capacity := v_capacity_raw::integer;
    if v_capacity > 20000 then
      raise exception 'Kapasitas ruangan maksimal 20000 orang.';
    end if;
  end if;
  if v_lab_sop is not null and char_length(v_lab_sop) > 1000 then
    raise exception 'Catatan SOP laboratorium maksimal 1000 karakter.';
  end if;
  if v_survey_status not in ('BELUM_SURVEY', 'PERLU_SURVEY', 'TERSURVEY', 'FIKSASI') then
    raise exception 'Status survei ruangan tidak valid.';
  end if;

  if v_surveyed_raw is not null then
    begin
      if v_surveyed_raw ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$' then
        v_surveyed_at := v_surveyed_raw::timestamp at time zone 'Asia/Jakarta';
      else
        v_surveyed_at := v_surveyed_raw::timestamptz;
      end if;
    exception when others then
      raise exception 'Format waktu survei tidak valid.';
    end;
  elsif v_survey_status in ('TERSURVEY', 'FIKSASI') then
    v_surveyed_at := statement_timestamp();
  end if;

  if v_id is null then
    insert into ops_core.venue_allocations (
      workspace_id, faculty_code, department_name, sub_event_type,
      primary_room, backup_room, capacity, can_enter_lab, requires_ppe,
      lab_sop_notes, survey_status, surveyed_at, updated_by
    ) values (
      p_workspace, v_faculty, v_dept, v_sub_event_type,
      v_primary_room, v_backup_room, v_capacity, v_can_enter_lab, v_requires_ppe,
      v_lab_sop, v_survey_status, v_surveyed_at, auth.uid()
    )
    returning id into v_saved_id;
  else
    update ops_core.venue_allocations
    set faculty_code = v_faculty,
        department_name = v_dept,
        sub_event_type = v_sub_event_type,
        primary_room = v_primary_room,
        backup_room = v_backup_room,
        capacity = v_capacity,
        can_enter_lab = v_can_enter_lab,
        requires_ppe = v_requires_ppe,
        lab_sop_notes = v_lab_sop,
        survey_status = v_survey_status,
        surveyed_at = coalesce(v_surveyed_at, surveyed_at),
        updated_by = auth.uid(),
        updated_at = statement_timestamp()
    where workspace_id = p_workspace and id = v_id
    returning id into v_saved_id;

    if not found then
      raise exception 'Data alokasi ruangan tidak ditemukan.';
    end if;
  end if;

  return v_saved_id;
end;
$$;

-- 6. RPC Simpan / Hapus Stakeholder & Sesi Asistensi HMD/BEM-F (`public.ops_assistance_save`)
create or replace function public.ops_assistance_save(p_workspace uuid, p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  actor_row record;
  v_record_type text := upper(btrim(coalesce(p_input->>'record_type', 'ASSISTANCE')));
  v_action text := upper(btrim(coalesce(p_input->>'action', 'SAVE')));
  v_id uuid := null;
  v_saved_id uuid;

  -- Stakeholder fields
  v_role_type text;
  v_full_name text;
  v_faculty text;
  v_dept_org text;
  v_sub_event_type text;
  v_conf_status text;
  v_notes text;

  -- Assistance fields
  v_stakeholder_id uuid := null;
  v_org_name text;
  v_sched_raw text;
  v_sched_at timestamptz := null;
  v_mode text;
  v_location_link text;
  v_staffli boolean;
  v_pic_pr boolean;
  v_pic_odl boolean;
  v_pic_tcp boolean;
  v_pic_spep boolean;
  v_pic_sf boolean;
  v_ppt_url text;
  v_minutes_url text;
  v_status text;
begin
  select * into actor_row from ops_core.require_member(p_workspace);

  if p_input is null or jsonb_typeof(p_input) <> 'object' then
    raise exception 'Format data stakeholder atau asistensi tidak valid.';
  end if;

  if v_record_type not in ('ASSISTANCE', 'STAKEHOLDER') then
    raise exception 'Jenis entitas asistensi tidak valid.';
  end if;

  if nullif(btrim(coalesce(p_input->>'id', '')), '') is not null then
    begin
      v_id := btrim(p_input->>'id')::uuid;
    exception when invalid_text_representation then
      raise exception 'ID data tidak valid.';
    end;
  end if;

  if v_action = 'DELETE' then
    if not private.is_org_admin_position(actor_row.actor_position) then
      raise exception 'Hanya PO, BPH, Kadiv, atau Wakadiv yang dapat menghapus data ini.' using errcode = '42501';
    end if;
    if v_id is null then
      raise exception 'ID data wajib diisi untuk menghapus.';
    end if;
    if v_record_type = 'STAKEHOLDER' then
      delete from ops_core.stakeholder_directory
      where workspace_id = p_workspace and id = v_id
      returning id into v_saved_id;
    else
      delete from ops_core.assistance_sessions
      where workspace_id = p_workspace and id = v_id
      returning id into v_saved_id;
    end if;
    if not found then
      raise exception 'Data tidak ditemukan.';
    end if;
    return v_saved_id;
  end if;

  if not private.has_full_event_scope(actor_row.actor_position) then
    raise exception 'Hanya jabatan Staff Ahli ke atas yang dapat mengelola stakeholder dan asistensi.' using errcode = '42501';
  end if;

  if v_record_type = 'STAKEHOLDER' then
    v_role_type := upper(btrim(coalesce(p_input->>'role_type', 'PERWAKILAN_HMD')));
    v_full_name := btrim(coalesce(p_input->>'full_name_with_title', ''));
    v_faculty := upper(btrim(coalesce(p_input->>'faculty_code', '')));
    v_dept_org := btrim(coalesce(p_input->>'department_or_org', ''));
    v_sub_event_type := upper(btrim(coalesce(p_input->>'sub_event_type', 'SAFARI_FACULTY')));
    v_conf_status := upper(btrim(coalesce(p_input->>'confirmation_status', 'BELUM_DIHUBUNGI')));
    v_notes := nullif(btrim(coalesce(p_input->>'notes', '')), '');

    if v_role_type not in ('DEKAN', 'DOSEN_ODL', 'PERWAKILAN_HMD', 'PERWAKILAN_BEMF') then
      raise exception 'Peran stakeholder tidak valid.';
    end if;
    if char_length(v_full_name) not between 2 and 180 then
      raise exception 'Nama lengkap beserta gelar resmi harus antara 2 dan 180 karakter.';
    end if;
    if char_length(v_faculty) not between 2 and 32 then
      raise exception 'Kode fakultas harus antara 2 dan 32 karakter.';
    end if;
    if char_length(v_dept_org) not between 2 and 140 then
      raise exception 'Departemen atau lembaga harus antara 2 dan 140 karakter.';
    end if;
    if v_sub_event_type not in ('START_POINT', 'ODL', 'TCP', 'SAFARI_FACULTY', 'END_POINT', 'UMUM') then
      raise exception 'Sub-event terkait tidak valid.';
    end if;
    if v_conf_status not in ('BELUM_DIHUBUNGI', 'DIHUBUNGI', 'TERKONFIRMASI', 'BERHALANGAN') then
      raise exception 'Status konfirmasi stakeholder tidak valid.';
    end if;
    if v_notes is not null and char_length(v_notes) > 500 then
      raise exception 'Catatan stakeholder maksimal 500 karakter.';
    end if;

    if v_id is null then
      insert into ops_core.stakeholder_directory (
        workspace_id, role_type, full_name_with_title, faculty_code,
        department_or_org, sub_event_type, confirmation_status, notes, updated_by
      ) values (
        p_workspace, v_role_type, v_full_name, v_faculty,
        v_dept_org, v_sub_event_type, v_conf_status, v_notes, auth.uid()
      )
      returning id into v_saved_id;
    else
      update ops_core.stakeholder_directory
      set role_type = v_role_type,
          full_name_with_title = v_full_name,
          faculty_code = v_faculty,
          department_or_org = v_dept_org,
          sub_event_type = v_sub_event_type,
          confirmation_status = v_conf_status,
          notes = v_notes,
          updated_by = auth.uid(),
          updated_at = statement_timestamp()
      where workspace_id = p_workspace and id = v_id
      returning id into v_saved_id;
      if not found then
        raise exception 'Data stakeholder tidak ditemukan.';
      end if;
    end if;
    return v_saved_id;
  end if;

  -- Entitas ASSISTANCE (Sesi Asistensi HMD / BEM-F)
  v_org_name := btrim(coalesce(p_input->>'organization_name', ''));
  v_faculty := upper(btrim(coalesce(p_input->>'faculty_code', '')));
  v_sched_raw := nullif(btrim(coalesce(p_input->>'scheduled_at', '')), '');
  v_mode := upper(btrim(coalesce(p_input->>'mode', 'OFFLINE')));
  v_location_link := nullif(btrim(coalesce(p_input->>'location_or_link', '')), '');
  v_staffli := coalesce(lower(btrim(coalesce(p_input->>'staffli_joined', 'false'))) = 'true', false);
  v_pic_pr := coalesce(lower(btrim(coalesce(p_input->>'pic_pr_joined', 'false'))) = 'true', false);
  v_pic_odl := coalesce(lower(btrim(coalesce(p_input->>'pic_odl_joined', 'false'))) = 'true', false);
  v_pic_tcp := coalesce(lower(btrim(coalesce(p_input->>'pic_tcp_joined', 'false'))) = 'true', false);
  v_pic_spep := coalesce(lower(btrim(coalesce(p_input->>'pic_spep_joined', 'false'))) = 'true', false);
  v_pic_sf := coalesce(lower(btrim(coalesce(p_input->>'pic_sf_joined', 'false'))) = 'true', false);
  v_ppt_url := nullif(btrim(coalesce(p_input->>'ppt_canva_url', '')), '');
  v_minutes_url := nullif(btrim(coalesce(p_input->>'minutes_doc_url', '')), '');
  v_status := upper(btrim(coalesce(p_input->>'status', 'BELUM')));
  v_notes := nullif(btrim(coalesce(p_input->>'notes', '')), '');

  if nullif(btrim(coalesce(p_input->>'stakeholder_id', '')), '') is not null then
    begin
      v_stakeholder_id := btrim(p_input->>'stakeholder_id')::uuid;
    exception when invalid_text_representation then
      raise exception 'ID stakeholder tidak valid.';
    end;
    if not exists (
      select 1 from ops_core.stakeholder_directory st
      where st.workspace_id = p_workspace and st.id = v_stakeholder_id
    ) then
      raise exception 'Stakeholder tidak ditemukan pada workspace ini.';
    end if;
  end if;

  if char_length(v_org_name) not between 2 and 140 then
    raise exception 'Nama HMD atau BEM-F harus antara 2 dan 140 karakter.';
  end if;
  if char_length(v_faculty) not between 2 and 32 then
    raise exception 'Kode fakultas harus antara 2 dan 32 karakter.';
  end if;
  if v_mode not in ('ONLINE', 'OFFLINE') then
    raise exception 'Mode asistensi harus ONLINE atau OFFLINE.';
  end if;
  if v_location_link is not null and char_length(v_location_link) > 500 then
    raise exception 'Lokasi atau tautan rapat maksimal 500 karakter.';
  end if;
  if v_status not in ('BELUM', 'TERJADWAL', 'SELESAI') then
    raise exception 'Status sesi asistensi tidak valid.';
  end if;
  if v_notes is not null and char_length(v_notes) > 1000 then
    raise exception 'Catatan asistensi maksimal 1000 karakter.';
  end if;

  if v_sched_raw is not null then
    begin
      if v_sched_raw ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$' then
        v_sched_at := v_sched_raw::timestamp at time zone 'Asia/Jakarta';
      else
        v_sched_at := v_sched_raw::timestamptz;
      end if;
    exception when others then
      raise exception 'Format jadwal asistensi tidak valid.';
    end;
  end if;

  if v_ppt_url is not null and (
    char_length(v_ppt_url) > 500
    or v_ppt_url !~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
  ) then
    raise exception 'Tautan PPT Asistensi harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.';
  end if;

  if v_minutes_url is not null and (
    char_length(v_minutes_url) > 500
    or v_minutes_url !~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
  ) then
    raise exception 'Tautan notulensi asistensi harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.';
  end if;

  if v_id is null then
    insert into ops_core.assistance_sessions (
      workspace_id, stakeholder_id, organization_name, faculty_code,
      scheduled_at, mode, location_or_link,
      staffli_joined, pic_pr_joined, pic_odl_joined, pic_tcp_joined, pic_spep_joined, pic_sf_joined,
      ppt_canva_url, minutes_doc_url, status, notes, updated_by
    ) values (
      p_workspace, v_stakeholder_id, v_org_name, v_faculty,
      v_sched_at, v_mode, v_location_link,
      v_staffli, v_pic_pr, v_pic_odl, v_pic_tcp, v_pic_spep, v_pic_sf,
      v_ppt_url, v_minutes_url, v_status, v_notes, auth.uid()
    )
    returning id into v_saved_id;
  else
    update ops_core.assistance_sessions
    set stakeholder_id = v_stakeholder_id,
        organization_name = v_org_name,
        faculty_code = v_faculty,
        scheduled_at = v_sched_at,
        mode = v_mode,
        location_or_link = v_location_link,
        staffli_joined = v_staffli,
        pic_pr_joined = v_pic_pr,
        pic_odl_joined = v_pic_odl,
        pic_tcp_joined = v_pic_tcp,
        pic_spep_joined = v_pic_spep,
        pic_sf_joined = v_pic_sf,
        ppt_canva_url = v_ppt_url,
        minutes_doc_url = v_minutes_url,
        status = v_status,
        notes = v_notes,
        updated_by = auth.uid(),
        updated_at = statement_timestamp()
    where workspace_id = p_workspace and id = v_id
    returning id into v_saved_id;
    if not found then
      raise exception 'Data sesi asistensi tidak ditemukan.';
    end if;
  end if;

  return v_saved_id;
end;
$$;

-- 7. Perbarui `public.handoff_snapshot` agar Paket Estafet 2029 mencakup Ruangan/Lab, Stakeholder, & Asistensi
create or replace function public.handoff_snapshot(p_workspace uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  actor_row record;
  ws_name text;
  actor_label text;
  total_income numeric;
  total_outgoing numeric;
begin
  select * into actor_row from ops_core.require_member(p_workspace);

  if not private.can_access_finance(actor_row.actor_position) then
    raise exception 'Ekspor Paket Estafet hanya tersedia untuk Kasubdiv/Wakasubdiv ke atas.' using errcode = '42501';
  end if;

  select w.name into ws_name from public.workspaces w where w.id = p_workspace;
  select private.display_label(p.full_name, u.email) into actor_label
  from auth.users u left join public.profiles p on p.id = u.id
  where u.id = auth.uid();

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
          'province_code', f.province_code,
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
          'note', s.note,
          'transaction_note', tx.note,
          'transaction_amount', case when tx.amount is not null then trim_scale(tx.amount)::text else null end,
          'transaction_status', tx.status::text
        ) order by s.status, s.due_date nulls last, lower(s.sponsor_name), s.id)
        from ops_core.sponsor_deliverables s
        left join finance.transactions tx on tx.id = s.transaction_id and tx.workspace_id = s.workspace_id
        where s.workspace_id = p_workspace
      ), '[]'::jsonb),
      'venues', coalesce((
        select jsonb_agg(jsonb_build_object(
          'faculty_code', v.faculty_code,
          'department_name', v.department_name,
          'sub_event_type', v.sub_event_type,
          'primary_room', v.primary_room,
          'backup_room', v.backup_room,
          'capacity', v.capacity,
          'can_enter_lab', v.can_enter_lab,
          'requires_ppe', v.requires_ppe,
          'lab_sop_notes', v.lab_sop_notes,
          'survey_status', v.survey_status
        ) order by v.faculty_code, lower(v.department_name), v.sub_event_type, v.id)
        from ops_core.venue_allocations v
        where v.workspace_id = p_workspace
      ), '[]'::jsonb),
      'stakeholders', coalesce((
        select jsonb_agg(jsonb_build_object(
          'role_type', st.role_type,
          'full_name_with_title', st.full_name_with_title,
          'faculty_code', st.faculty_code,
          'department_or_org', st.department_or_org,
          'sub_event_type', st.sub_event_type,
          'confirmation_status', st.confirmation_status
        ) order by st.faculty_code, st.role_type, lower(st.full_name_with_title), st.id)
        from ops_core.stakeholder_directory st
        where st.workspace_id = p_workspace
      ), '[]'::jsonb),
      'assistance_sessions', coalesce((
        select jsonb_agg(jsonb_build_object(
          'organization_name', a.organization_name,
          'faculty_code', a.faculty_code,
          'scheduled_at', a.scheduled_at,
          'mode', a.mode,
          'location_or_link', a.location_or_link,
          'staffli_joined', a.staffli_joined,
          'pic_pr_joined', a.pic_pr_joined,
          'pic_odl_joined', a.pic_odl_joined,
          'pic_tcp_joined', a.pic_tcp_joined,
          'pic_spep_joined', a.pic_spep_joined,
          'pic_sf_joined', a.pic_sf_joined,
          'quorum_met', (
            a.staffli_joined
            and a.pic_pr_joined
            and a.pic_odl_joined
            and a.pic_tcp_joined
            and a.pic_spep_joined
            and a.pic_sf_joined
          ),
          'ppt_canva_url', a.ppt_canva_url,
          'minutes_doc_url', a.minutes_doc_url,
          'status', a.status
        ) order by a.status, a.scheduled_at nulls last, lower(a.organization_name), a.id)
        from ops_core.assistance_sessions a
        where a.workspace_id = p_workspace
      ), '[]'::jsonb)
    ),
    'requests_summary', jsonb_build_object(
      'total_incoming', (select count(*)::integer from requests_ops.service_requests r where r.target_workspace_id = p_workspace),
      'completed_incoming', (select count(*)::integer from requests_ops.service_requests r where r.target_workspace_id = p_workspace and r.status = 'COMPLETED'),
      'revised_incoming', (select count(*)::integer from requests_ops.service_requests r where r.target_workspace_id = p_workspace and r.revision_count > 0)
    ),
    'meetings_summary', jsonb_build_object(
      'total_meetings', (select count(*)::integer from meetings_ops.meetings m where m.workspace_id = p_workspace),
      'total_attendances', (
        select count(*)::integer
        from meetings_ops.attendances a
        join meetings_ops.meetings m on m.id = a.meeting_id
        where m.workspace_id = p_workspace
      )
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

revoke all on function
  public.ops_overview(uuid),
  public.ops_venue_save(uuid, jsonb),
  public.ops_assistance_save(uuid, jsonb),
  public.handoff_snapshot(uuid)
  from public, anon, authenticated;

grant execute on function
  public.ops_overview(uuid),
  public.ops_venue_save(uuid, jsonb),
  public.ops_assistance_save(uuid, jsonb),
  public.handoff_snapshot(uuid)
  to authenticated;
