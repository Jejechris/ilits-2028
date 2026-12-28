-- ============================================================================
-- Migrasi 27: Notulensi Open Recruitment (Oprec) Staff & Penilaian Kinerja
--             Staff Berkala (Input Kasubdiv/Wakasubdiv — Fondasi Best Staff
--             & Farewell Party)
--
-- Aturan RBAC & Privasi Ketat:
-- 1. Staff biasa (`STAFF`) diblokir total (`42501`) dari skema `recruitment_ops`.
-- 2. Notulensi wawancara Oprec dapat diinput & dibaca oleh `PO..STAFF_AHLI`
--    sesuai cakupan unitnya; keputusan final (`ACCEPTED`/`REJECTED`/`WAITLIST`)
--    khusus `PO..WAKASUBDIV`.
-- 3. Penilaian kinerja staff & nominasi Farewell Party HANYA dapat dibaca dan
--    diinput oleh `KASUBDIV`, `WAKASUBDIV`, `KADIV`, `WAKADIV`, `PO`, `BPH`
--    pada cakupan unit terkait (`STAFF_AHLI` & `STAFF` diblokir total).
-- 4. Seluruh kolom Foreign Key tercakup B-tree index penuh (`unindexed_fk_count = 0`).
-- ============================================================================

create schema if not exists recruitment_ops;
revoke all on schema recruitment_ops from public, anon, authenticated;

do $$
begin
  if not exists (
    select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'recruitment_ops' and t.typname = 'candidate_stage'
  ) then
    create type recruitment_ops.candidate_stage as enum (
      'SCREENING',
      'INTERVIEW',
      'ACCEPTED',
      'WAITLIST',
      'REJECTED'
    );
  end if;

  if not exists (
    select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'recruitment_ops' and t.typname = 'interview_recommendation'
  ) then
    create type recruitment_ops.interview_recommendation as enum (
      'STRONGLY_RECOMMEND',
      'RECOMMEND',
      'CONSIDER',
      'DO_NOT_RECOMMEND'
    );
  end if;

  if not exists (
    select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'recruitment_ops' and t.typname = 'evaluation_period'
  ) then
    create type recruitment_ops.evaluation_period as enum (
      'PRA_EVENT',
      'MENUJU_HARI_H',
      'HARI_H',
      'EVALUASI_AKHIR'
    );
  end if;
end;
$$;

-- 1. Tabel Kandidat & Notulensi Wawancara Oprec Staff
create table if not exists recruitment_ops.candidates (
  id uuid primary key default gen_random_uuid(),
  org_root_id uuid not null references public.workspaces(id) on delete cascade,
  target_workspace_id uuid not null references public.workspaces(id) on delete cascade,
  secondary_workspace_id uuid references public.workspaces(id) on delete set null,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  nrp text check (nrp is null or char_length(btrim(nrp)) between 4 and 32),
  email text check (email is null or char_length(btrim(email)) <= 160),
  department text check (department is null or char_length(btrim(department)) <= 120),
  batch_year text check (batch_year is null or char_length(btrim(batch_year)) <= 16),
  portfolio_url text check (
    portfolio_url is null
    or (
      char_length(portfolio_url) <= 500
      and portfolio_url ~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
    )
  ),
  stage recruitment_ops.candidate_stage not null default 'SCREENING',
  interview_at timestamptz,
  recommendation recruitment_ops.interview_recommendation,
  score_commitment smallint check (score_commitment is null or score_commitment between 1 and 5),
  score_communication smallint check (score_communication is null or score_communication between 1 and 5),
  score_skill smallint check (score_skill is null or score_skill between 1 and 5),
  score_teamwork smallint check (score_teamwork is null or score_teamwork between 1 and 5),
  minutes_notes text not null default '' check (char_length(minutes_notes) <= 6000),
  strengths text check (strengths is null or char_length(btrim(strengths)) <= 1000),
  concerns text check (concerns is null or char_length(btrim(concerns)) <= 1000),
  decision_note text check (decision_note is null or char_length(btrim(decision_note)) <= 500),
  interviewer_id uuid not null references public.profiles(id) on delete restrict,
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp()
);

create index if not exists idx_candidates_org_root_id
  on recruitment_ops.candidates (org_root_id, updated_at desc, id desc);
create index if not exists idx_candidates_target_workspace_id
  on recruitment_ops.candidates (target_workspace_id, stage, updated_at desc);
create index if not exists idx_candidates_secondary_workspace_id
  on recruitment_ops.candidates (secondary_workspace_id);
create index if not exists idx_candidates_interviewer_id
  on recruitment_ops.candidates (interviewer_id);
create index if not exists idx_candidates_decided_by
  on recruitment_ops.candidates (decided_by);

-- 2. Tabel Penilaian Kinerja Staff Berkala (Input Kasubdiv & Wakasubdiv — Fondasi Farewell Party)
create table if not exists recruitment_ops.staff_evaluations (
  id uuid primary key default gen_random_uuid(),
  org_root_id uuid not null references public.workspaces(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  staff_user_id uuid not null references public.profiles(id) on delete restrict,
  evaluator_id uuid not null references public.profiles(id) on delete restrict,
  period recruitment_ops.evaluation_period not null,
  attendance_score smallint not null check (attendance_score between 1 and 5),
  delivery_score smallint not null check (delivery_score between 1 and 5),
  initiative_score smallint not null check (initiative_score between 1 and 5),
  communication_score smallint not null check (communication_score between 1 and 5),
  appreciation_note text check (appreciation_note is null or char_length(btrim(appreciation_note)) <= 1000),
  improvement_note text check (improvement_note is null or char_length(btrim(improvement_note)) <= 1000),
  farewell_nominee boolean not null default false,
  farewell_award_tag text check (farewell_award_tag is null or char_length(btrim(farewell_award_tag)) <= 80),
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  constraint staff_evaluations_unique_period unique (workspace_id, staff_user_id, period)
);

create index if not exists idx_staff_evals_org_root_id
  on recruitment_ops.staff_evaluations (org_root_id, period, updated_at desc);
create index if not exists idx_staff_evals_workspace_id
  on recruitment_ops.staff_evaluations (workspace_id, period);
create index if not exists idx_staff_evals_staff_user_id
  on recruitment_ops.staff_evaluations (staff_user_id);
create index if not exists idx_staff_evals_evaluator_id
  on recruitment_ops.staff_evaluations (evaluator_id);

alter table recruitment_ops.candidates enable row level security;
alter table recruitment_ops.staff_evaluations enable row level security;

-- Helper otorisasi penilai & pengambil keputusan rekrutmen (`PO..WAKASUBDIV`)
create or replace function private.can_evaluate_unit_staff(p_pos public.organization_position)
returns boolean
language sql immutable strict
set search_path = ''
as $$
  select p_pos in ('PO', 'BPH', 'KADIV', 'WAKADIV', 'KASUBDIV', 'WAKASUBDIV');
$$;

-- 3. RPC Overview Rekrutmen & Penilaian Staff
create or replace function public.recruitment_overview(p_workspace uuid default null)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  v_can_oprec boolean;
  v_can_decide boolean;
  v_can_eval boolean;
  v_is_exec boolean;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  select
    coalesce(bool_or(private.has_full_event_scope(aw.position)), false),
    coalesce(bool_or(private.can_evaluate_unit_staff(aw.position)), false),
    coalesce(bool_or(private.can_evaluate_unit_staff(aw.position)), false),
    coalesce(bool_or(aw.unit_type = 'EXECUTIVE' and aw.position in ('PO', 'BPH')), false)
  into v_can_oprec, v_can_decide, v_can_eval, v_is_exec
  from private.accessible_workspaces_for(actor_id) aw
  where aw.kind = 'ORGANISASI';

  if not v_can_oprec then
    raise exception 'Akses notulensi Oprec dan penilaian staff hanya tersedia untuk Staff Ahli ke atas.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'can_decide_oprec', v_can_decide,
    'can_evaluate_staff', v_can_eval,
    'is_executive', v_is_exec,
    'units', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', aw.workspace_id,
        'name', aw.name,
        'unit_type', aw.unit_type,
        'parent_name', aw.parent_name,
        'position', aw.position,
        'can_decide', private.can_evaluate_unit_staff(aw.position),
        'can_evaluate', private.can_evaluate_unit_staff(aw.position)
      ) order by
        case aw.unit_type when 'EXECUTIVE' then 1 when 'DIVISION' then 2 when 'SUB_DIVISION' then 3 else 4 end,
        lower(aw.name),
        aw.workspace_id
      )
      from private.accessible_workspaces_for(actor_id) aw
      where aw.kind = 'ORGANISASI'
        and private.has_full_event_scope(aw.position)
    ), '[]'::jsonb),
    'candidates', coalesce((
      select jsonb_agg(c_row order by c_row.updated_at desc, c_row.created_at desc, c_row.id desc)
      from (
        select
          c.id,
          c.org_root_id,
          c.target_workspace_id,
          tgt.name as target_name,
          tgt.unit_type as target_unit_type,
          c.secondary_workspace_id,
          sec.name as secondary_name,
          c.full_name,
          c.nrp,
          c.email,
          c.department,
          c.batch_year,
          c.portfolio_url,
          c.stage,
          c.interview_at,
          c.recommendation,
          c.score_commitment,
          c.score_communication,
          c.score_skill,
          c.score_teamwork,
          case
            when (
              (case when c.score_commitment is not null then 1 else 0 end)
              + (case when c.score_communication is not null then 1 else 0 end)
              + (case when c.score_skill is not null then 1 else 0 end)
              + (case when c.score_teamwork is not null then 1 else 0 end)
            ) > 0 then round((
              coalesce(c.score_commitment, 0)
              + coalesce(c.score_communication, 0)
              + coalesce(c.score_skill, 0)
              + coalesce(c.score_teamwork, 0)
            )::numeric / (
              (case when c.score_commitment is not null then 1 else 0 end)
              + (case when c.score_communication is not null then 1 else 0 end)
              + (case when c.score_skill is not null then 1 else 0 end)
              + (case when c.score_teamwork is not null then 1 else 0 end)
            ), 2)
            else null
          end as avg_score,
          c.minutes_notes,
          c.strengths,
          c.concerns,
          c.decision_note,
          private.display_label(int_prof.full_name, int_user.email) as interviewer_name,
          case
            when c.decided_by is not null then private.display_label(dec_prof.full_name, dec_user.email)
            else null
          end as decided_by_name,
          c.decided_at,
          c.created_at,
          c.updated_at,
          private.has_full_event_scope(aw.position) as can_edit,
          private.can_evaluate_unit_staff(aw.position) as can_decide,
          private.is_org_admin_position(aw.position) as can_delete
        from recruitment_ops.candidates c
        join private.accessible_workspaces_for(actor_id) aw
          on aw.workspace_id = c.target_workspace_id
          and aw.kind = 'ORGANISASI'
          and private.has_full_event_scope(aw.position)
        join public.workspaces tgt on tgt.id = c.target_workspace_id
        left join public.workspaces sec on sec.id = c.secondary_workspace_id
        join auth.users int_user on int_user.id = c.interviewer_id
        left join public.profiles int_prof on int_prof.id = c.interviewer_id
        left join auth.users dec_user on dec_user.id = c.decided_by
        left join public.profiles dec_prof on dec_prof.id = c.decided_by
        where (p_workspace is null or c.target_workspace_id = p_workspace)
        order by c.updated_at desc, c.created_at desc, c.id desc
        limit 150
      ) as c_row
    ), '[]'::jsonb),
    'evaluable_staff', case
      when v_can_eval then coalesce((
        select jsonb_agg(s_row order by lower(s_row.workspace_name) asc, lower(s_row.name) asc)
        from (
          select
            wm.user_id,
            wm.workspace_id,
            aw.name as workspace_name,
            aw.unit_type as workspace_unit_type,
            wm.position,
            private.display_label(sp.full_name, su.email) as name,
            split_part(lower(su.email), '@', 1) as username,
            su.email,
            (
              select count(*)::integer
              from meetings_ops.attendances a
              join meetings_ops.meetings mt on mt.id = a.meeting_id
              where a.user_id = wm.user_id
                and mt.org_root_id = private.org_root_for(wm.workspace_id)
            ) as meeting_checkins_count,
            (
              select count(*)::integer
              from event_ops.tasks tk
              where tk.workspace_id = wm.workspace_id
                and tk.owner_id = wm.user_id
                and tk.progress = 100
            ) as completed_tasks_count
          from private.accessible_workspaces_for(actor_id) aw
          join public.workspace_members wm
            on wm.workspace_id = aw.workspace_id
            and wm.position in ('STAFF', 'STAFF_AHLI')
            and wm.user_id <> actor_id
          join auth.users su on su.id = wm.user_id
          left join public.profiles sp on sp.id = wm.user_id
          where aw.kind = 'ORGANISASI'
            and private.can_evaluate_unit_staff(aw.position)
            and (p_workspace is null or aw.workspace_id = p_workspace)
        ) as s_row
      ), '[]'::jsonb)
      else '[]'::jsonb
    end,
    'evaluations', case
      when v_can_eval then coalesce((
        select jsonb_agg(e_row order by e_row.updated_at desc, e_row.id desc)
        from (
          select
            e.id,
            e.workspace_id,
            aw.name as workspace_name,
            e.staff_user_id,
            private.display_label(sp.full_name, su.email) as staff_name,
            split_part(lower(su.email), '@', 1) as staff_username,
            coalesce(wm.position::text, 'STAFF') as staff_position,
            e.evaluator_id,
            private.display_label(ep.full_name, eu.email) as evaluator_name,
            e.period,
            e.attendance_score,
            e.delivery_score,
            e.initiative_score,
            e.communication_score,
            round((e.attendance_score + e.delivery_score + e.initiative_score + e.communication_score)::numeric / 4.0, 2) as avg_score,
            e.appreciation_note,
            e.improvement_note,
            e.farewell_nominee,
            e.farewell_award_tag,
            (
              select count(*)::integer
              from meetings_ops.attendances a
              join meetings_ops.meetings mt on mt.id = a.meeting_id
              where a.user_id = e.staff_user_id
                and mt.org_root_id = e.org_root_id
            ) as meeting_checkins_count,
            e.created_at,
            e.updated_at
          from recruitment_ops.staff_evaluations e
          join private.accessible_workspaces_for(actor_id) aw
            on aw.workspace_id = e.workspace_id
            and aw.kind = 'ORGANISASI'
            and private.can_evaluate_unit_staff(aw.position)
          join auth.users su on su.id = e.staff_user_id
          left join public.profiles sp on sp.id = e.staff_user_id
          left join public.workspace_members wm
            on wm.workspace_id = e.workspace_id and wm.user_id = e.staff_user_id
          join auth.users eu on eu.id = e.evaluator_id
          left join public.profiles ep on ep.id = e.evaluator_id
          where (p_workspace is null or e.workspace_id = p_workspace)
          order by e.updated_at desc, e.id desc
          limit 200
        ) as e_row
      ), '[]'::jsonb)
      else '[]'::jsonb
    end,
    'farewell_shortlist', case
      when v_can_eval then coalesce((
        select jsonb_agg(f_row order by f_row.nominee_votes desc, f_row.avg_total desc, lower(f_row.staff_name) asc)
        from (
          select
            e.staff_user_id,
            private.display_label(sp.full_name, su.email) as staff_name,
            split_part(lower(su.email), '@', 1) as staff_username,
            max(aw.name) as workspace_name,
            count(*)::integer as eval_count,
            round(avg((e.attendance_score + e.delivery_score + e.initiative_score + e.communication_score)::numeric / 4.0), 2) as avg_total,
            count(*) filter (where e.farewell_nominee)::integer as nominee_votes,
            coalesce(array_remove(array_agg(distinct e.farewell_award_tag), null), '{}'::text[]) as award_tags,
            (
              select count(*)::integer
              from meetings_ops.attendances a
              join meetings_ops.meetings mt on mt.id = a.meeting_id
              where a.user_id = e.staff_user_id
                and mt.org_root_id = max(e.org_root_id::text)::uuid
            ) as meeting_checkins_count
          from recruitment_ops.staff_evaluations e
          join private.accessible_workspaces_for(actor_id) aw
            on aw.workspace_id = e.workspace_id
            and aw.kind = 'ORGANISASI'
            and private.can_evaluate_unit_staff(aw.position)
          join auth.users su on su.id = e.staff_user_id
          left join public.profiles sp on sp.id = e.staff_user_id
          where (p_workspace is null or e.workspace_id = p_workspace)
          group by e.staff_user_id, sp.full_name, su.email
          limit 40
        ) as f_row
      ), '[]'::jsonb)
      else '[]'::jsonb
    end
  );
end;
$$;

-- 4. RPC Simpan / Ubah / Hapus Notulensi Kandidat Oprec Staff
create or replace function public.recruitment_candidate_save(p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  v_action text := upper(btrim(coalesce(p_input->>'action', 'SAVE')));
  v_id uuid := nullif(btrim(coalesce(p_input->>'id', '')), '')::uuid;
  v_target_ws uuid;
  v_secondary_ws uuid := null;
  v_org_root uuid;
  v_pos public.organization_position;
  v_existing recruitment_ops.candidates;

  v_name text := btrim(coalesce(p_input->>'full_name', ''));
  v_nrp text := nullif(btrim(coalesce(p_input->>'nrp', '')), '');
  v_email text := nullif(lower(btrim(coalesce(p_input->>'email', ''))), '');
  v_dept text := nullif(btrim(coalesce(p_input->>'department', '')), '');
  v_batch text := nullif(btrim(coalesce(p_input->>'batch_year', '')), '');
  v_portfolio text := nullif(btrim(coalesce(p_input->>'portfolio_url', '')), '');
  v_stage_text text := upper(btrim(coalesce(p_input->>'stage', 'SCREENING')));
  v_stage recruitment_ops.candidate_stage;
  v_interview_raw text := nullif(btrim(coalesce(p_input->>'interview_at', '')), '');
  v_interview_at timestamptz := null;
  v_rec_text text := nullif(upper(btrim(coalesce(p_input->>'recommendation', ''))), '');
  v_rec recruitment_ops.interview_recommendation := null;
  v_s_commit smallint := null;
  v_s_comm smallint := null;
  v_s_skill smallint := null;
  v_s_team smallint := null;
  v_minutes text := coalesce(p_input->>'minutes_notes', '');
  v_strengths text := nullif(btrim(coalesce(p_input->>'strengths', '')), '');
  v_concerns text := nullif(btrim(coalesce(p_input->>'concerns', '')), '');
  v_decision_note text := nullif(btrim(coalesce(p_input->>'decision_note', '')), '');
  v_saved_id uuid;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  if p_input is null or jsonb_typeof(p_input) <> 'object' then
    raise exception 'Format data kandidat tidak valid.';
  end if;

  if v_action = 'DELETE' then
    if v_id is null then
      raise exception 'ID kandidat wajib diisi untuk menghapus.';
    end if;
    select * into v_existing from recruitment_ops.candidates where id = v_id;
    if not found then
      raise exception 'Data kandidat tidak ditemukan.';
    end if;
    select em.position into v_pos
    from private.effective_membership(v_existing.target_workspace_id, actor_id) em
    where em.workspace_kind = 'ORGANISASI';
    if not found or not private.is_org_admin_position(v_pos) then
      raise exception 'Hanya PO, BPH, Kadiv, atau Wakadiv unit terkait yang dapat menghapus kandidat.' using errcode = '42501';
    end if;
    delete from recruitment_ops.candidates where id = v_id returning id into v_saved_id;
    return v_saved_id;
  end if;

  begin
    v_target_ws := nullif(btrim(coalesce(p_input->>'target_workspace_id', '')), '')::uuid;
  exception when invalid_text_representation then
    raise exception 'Unit tujuan Oprec tidak valid.';
  end;

  if v_target_ws is null then
    raise exception 'Pilih Divisi atau Sub-Divisi tujuan pendaftar.';
  end if;

  select em.position into v_pos
  from private.effective_membership(v_target_ws, actor_id) em
  where em.workspace_kind = 'ORGANISASI';

  if not found or not private.has_full_event_scope(v_pos) then
    raise exception 'Anda tidak memiliki akses pewawancara untuk unit ini.' using errcode = '42501';
  end if;

  v_org_root := private.org_root_for(v_target_ws);
  if v_org_root is null then
    raise exception 'Unit organisasi tidak valid.';
  end if;

  if nullif(btrim(coalesce(p_input->>'secondary_workspace_id', '')), '') is not null then
    begin
      v_secondary_ws := btrim(p_input->>'secondary_workspace_id')::uuid;
    exception when invalid_text_representation then
      raise exception 'Unit pilihan kedua tidak valid.';
    end;
    if private.org_root_for(v_secondary_ws) is distinct from v_org_root then
      raise exception 'Unit pilihan kedua harus berasal dari organisasi yang sama.';
    end if;
  end if;

  if char_length(v_name) not between 2 and 120 then
    raise exception 'Nama lengkap pendaftar harus antara 2 dan 120 karakter.';
  end if;
  if v_nrp is not null and char_length(v_nrp) not between 4 and 32 then
    raise exception 'NRP harus antara 4 dan 32 karakter.';
  end if;
  if v_email is not null and char_length(v_email) > 160 then
    raise exception 'Email pendaftar maksimal 160 karakter.';
  end if;
  if v_portfolio is not null and (
    char_length(v_portfolio) > 500
    or v_portfolio !~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
  ) then
    raise exception 'Tautan CV/portofolio harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.';
  end if;

  if v_stage_text not in ('SCREENING', 'INTERVIEW', 'ACCEPTED', 'WAITLIST', 'REJECTED') then
    raise exception 'Tahap seleksi tidak valid.';
  end if;
  v_stage := v_stage_text::recruitment_ops.candidate_stage;

  if v_stage in ('ACCEPTED', 'WAITLIST', 'REJECTED') and not private.can_evaluate_unit_staff(v_pos) then
    raise exception 'Hanya Kasubdiv/Wakasubdiv ke atas yang dapat menetapkan keputusan akhir Oprec (Diterima/Waitlist/Ditolak).' using errcode = '42501';
  end if;

  if v_interview_raw is not null then
    begin
      if v_interview_raw ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$' then
        v_interview_at := (v_interview_raw::timestamp at time zone 'Asia/Jakarta');
      else
        v_interview_at := v_interview_raw::timestamptz;
      end if;
    exception when others then
      raise exception 'Format jadwal wawancara tidak valid.';
    end;
  end if;

  if v_rec_text is not null then
    if v_rec_text not in ('STRONGLY_RECOMMEND', 'RECOMMEND', 'CONSIDER', 'DO_NOT_RECOMMEND') then
      raise exception 'Rekomendasi pewawancara tidak valid.';
    end if;
    v_rec := v_rec_text::recruitment_ops.interview_recommendation;
  end if;

  if nullif(btrim(coalesce(p_input->>'score_commitment', '')), '') is not null then
    v_s_commit := (p_input->>'score_commitment')::smallint;
    if v_s_commit not between 1 and 5 then raise exception 'Skor komitmen harus 1 sampai 5.'; end if;
  end if;
  if nullif(btrim(coalesce(p_input->>'score_communication', '')), '') is not null then
    v_s_comm := (p_input->>'score_communication')::smallint;
    if v_s_comm not between 1 and 5 then raise exception 'Skor komunikasi harus 1 sampai 5.'; end if;
  end if;
  if nullif(btrim(coalesce(p_input->>'score_skill', '')), '') is not null then
    v_s_skill := (p_input->>'score_skill')::smallint;
    if v_s_skill not between 1 and 5 then raise exception 'Skor keahlian bidang harus 1 sampai 5.'; end if;
  end if;
  if nullif(btrim(coalesce(p_input->>'score_teamwork', '')), '') is not null then
    v_s_team := (p_input->>'score_teamwork')::smallint;
    if v_s_team not between 1 and 5 then raise exception 'Skor kerja tim harus 1 sampai 5.'; end if;
  end if;

  if char_length(v_minutes) > 6000 then
    raise exception 'Notulensi wawancara maksimal 6000 karakter.';
  end if;

  if v_id is null then
    insert into recruitment_ops.candidates (
      org_root_id, target_workspace_id, secondary_workspace_id,
      full_name, nrp, email, department, batch_year, portfolio_url,
      stage, interview_at, recommendation,
      score_commitment, score_communication, score_skill, score_teamwork,
      minutes_notes, strengths, concerns, decision_note,
      interviewer_id, decided_by, decided_at
    ) values (
      v_org_root, v_target_ws, v_secondary_ws,
      v_name, v_nrp, v_email, v_dept, v_batch, v_portfolio,
      v_stage, v_interview_at, v_rec,
      v_s_commit, v_s_comm, v_s_skill, v_s_team,
      v_minutes, v_strengths, v_concerns, v_decision_note,
      actor_id,
      case when v_stage in ('ACCEPTED', 'WAITLIST', 'REJECTED') then actor_id else null end,
      case when v_stage in ('ACCEPTED', 'WAITLIST', 'REJECTED') then statement_timestamp() else null end
    )
    returning id into v_saved_id;
  else
    select * into v_existing from recruitment_ops.candidates where id = v_id;
    if not found then
      raise exception 'Data kandidat tidak ditemukan.';
    end if;
    if not exists (
      select 1 from private.effective_membership(v_existing.target_workspace_id, actor_id) em
      where em.workspace_kind = 'ORGANISASI' and private.has_full_event_scope(em.position)
    ) then
      raise exception 'Anda tidak memiliki wewenang mengubah kandidat ini.' using errcode = '42501';
    end if;

    update recruitment_ops.candidates
    set target_workspace_id = v_target_ws,
        secondary_workspace_id = v_secondary_ws,
        full_name = v_name,
        nrp = v_nrp,
        email = v_email,
        department = v_dept,
        batch_year = v_batch,
        portfolio_url = v_portfolio,
        stage = v_stage,
        interview_at = v_interview_at,
        recommendation = v_rec,
        score_commitment = v_s_commit,
        score_communication = v_s_comm,
        score_skill = v_s_skill,
        score_teamwork = v_s_team,
        minutes_notes = v_minutes,
        strengths = v_strengths,
        concerns = v_concerns,
        decision_note = v_decision_note,
        decided_by = case
          when v_stage in ('ACCEPTED', 'WAITLIST', 'REJECTED') then actor_id
          else decided_by
        end,
        decided_at = case
          when v_stage in ('ACCEPTED', 'WAITLIST', 'REJECTED') then statement_timestamp()
          else decided_at
        end,
        updated_at = statement_timestamp()
    where id = v_id
    returning id into v_saved_id;
  end if;

  return v_saved_id;
end;
$$;

-- 5. RPC Simpan Penilaian Kinerja Staff (Kasubdiv/Wakasubdiv ke atas; Staff & Staff Ahli Ditolak 42501)
create or replace function public.staff_evaluation_save(p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  v_workspace_id uuid;
  v_staff_id uuid;
  v_org_root uuid;
  v_pos public.organization_position;
  v_period_text text := upper(btrim(coalesce(p_input->>'period', 'PRA_EVENT')));
  v_period recruitment_ops.evaluation_period;
  v_att smallint;
  v_del smallint;
  v_ini smallint;
  v_com smallint;
  v_appreciation text := nullif(btrim(coalesce(p_input->>'appreciation_note', '')), '');
  v_improvement text := nullif(btrim(coalesce(p_input->>'improvement_note', '')), '');
  v_nominee boolean := coalesce(lower(btrim(coalesce(p_input->>'farewell_nominee', 'false'))) = 'true', false);
  v_award_tag text := nullif(btrim(coalesce(p_input->>'farewell_award_tag', '')), '');
  v_saved_id uuid;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  if p_input is null or jsonb_typeof(p_input) <> 'object' then
    raise exception 'Format penilaian staff tidak valid.';
  end if;

  begin
    v_workspace_id := nullif(btrim(coalesce(p_input->>'workspace_id', '')), '')::uuid;
    v_staff_id := nullif(btrim(coalesce(p_input->>'staff_user_id', '')), '')::uuid;
  exception when invalid_text_representation then
    raise exception 'ID unit atau staff tidak valid.';
  end;

  if v_workspace_id is null or v_staff_id is null then
    raise exception 'Unit dan nama staff yang dinilai wajib dipilih.';
  end if;

  select em.position into v_pos
  from private.effective_membership(v_workspace_id, actor_id) em
  where em.workspace_kind = 'ORGANISASI';

  if not found or not private.can_evaluate_unit_staff(v_pos) then
    raise exception 'Hanya Kasubdiv, Wakasubdiv, Kadiv, Wakadiv, PO, atau BPH yang dapat menginput penilaian kinerja staff.' using errcode = '42501';
  end if;

  if v_staff_id = actor_id then
    raise exception 'Penilai tidak dapat menilai dirinya sendiri.';
  end if;

  if not exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = v_workspace_id
      and wm.user_id = v_staff_id
      and wm.position in ('STAFF', 'STAFF_AHLI')
  ) then
    raise exception 'Staff tidak terdaftar sebagai Staff atau Staff Ahli pada unit tersebut.';
  end if;

  v_org_root := private.org_root_for(v_workspace_id);
  if v_org_root is null then
    raise exception 'Unit organisasi tidak valid.';
  end if;

  if v_period_text not in ('PRA_EVENT', 'MENUJU_HARI_H', 'HARI_H', 'EVALUASI_AKHIR') then
    raise exception 'Periode penilaian tidak valid.';
  end if;
  v_period := v_period_text::recruitment_ops.evaluation_period;

  begin
    v_att := (p_input->>'attendance_score')::smallint;
    v_del := (p_input->>'delivery_score')::smallint;
    v_ini := (p_input->>'initiative_score')::smallint;
    v_com := (p_input->>'communication_score')::smallint;
  exception when others then
    raise exception 'Semua skor kriteria penilaian wajib diisi angka 1 sampai 5.';
  end;

  if v_att not between 1 and 5
    or v_del not between 1 and 5
    or v_ini not between 1 and 5
    or v_com not between 1 and 5 then
    raise exception 'Skor penilaian harus antara 1 dan 5.';
  end if;

  if v_appreciation is not null and char_length(v_appreciation) > 1000 then
    raise exception 'Catatan apresiasi maksimal 1000 karakter.';
  end if;
  if v_improvement is not null and char_length(v_improvement) > 1000 then
    raise exception 'Catatan perbaikan maksimal 1000 karakter.';
  end if;
  if v_award_tag is not null and char_length(v_award_tag) > 80 then
    raise exception 'Label nominasi Farewell Party maksimal 80 karakter.';
  end if;

  insert into recruitment_ops.staff_evaluations (
    org_root_id, workspace_id, staff_user_id, evaluator_id, period,
    attendance_score, delivery_score, initiative_score, communication_score,
    appreciation_note, improvement_note, farewell_nominee, farewell_award_tag
  ) values (
    v_org_root, v_workspace_id, v_staff_id, actor_id, v_period,
    v_att, v_del, v_ini, v_com,
    v_appreciation, v_improvement, v_nominee,
    case when v_nominee then v_award_tag else null end
  )
  on conflict (workspace_id, staff_user_id, period)
  do update set
    evaluator_id = excluded.evaluator_id,
    attendance_score = excluded.attendance_score,
    delivery_score = excluded.delivery_score,
    initiative_score = excluded.initiative_score,
    communication_score = excluded.communication_score,
    appreciation_note = excluded.appreciation_note,
    improvement_note = excluded.improvement_note,
    farewell_nominee = excluded.farewell_nominee,
    farewell_award_tag = excluded.farewell_award_tag,
    updated_at = statement_timestamp()
  returning id into v_saved_id;

  return v_saved_id;
end;
$$;

-- 6. Hak Eksekusi RPC & Helper Private
revoke all on function
  private.can_evaluate_unit_staff(public.organization_position)
  from public, anon, authenticated;

revoke all on function
  public.recruitment_overview(uuid),
  public.recruitment_candidate_save(jsonb),
  public.staff_evaluation_save(jsonb)
  from public, anon, authenticated;

grant execute on function
  public.recruitment_overview(uuid),
  public.recruitment_candidate_save(jsonb),
  public.staff_evaluation_save(jsonb)
  to authenticated;
