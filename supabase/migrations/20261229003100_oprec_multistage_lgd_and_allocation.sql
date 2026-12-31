-- ============================================================================
-- Migrasi 31 (Fase D): Oprec Multi-Tahap (Seleksi Berkas, Bank Kode Soal LGD,
--                      Sidang Perebutan Alokasi, & Onboarding RSVP)
--
-- Cakupan:
-- 1. `recruitment_ops.lgd_question_codes`:
--    - Bank kode soal LGD per hari (`day_label`, `question_code`, `prompt_summary`,
--      `criteria_json` rubrik skala 1–4, `is_active`).
-- 2. Perluasan `recruitment_ops.candidates`:
--    - `berkas_score` (`numeric(4,2)`), `berkas_status` (`PENDING`, `LOLOS_BERKAS`, `GUGUR`),
--      `division_asset_notes`, `lgd_code`, `interview_rubric_avg` (`numeric(4,2)`),
--      `allocation_status` (`PENDING`, `DIPEREBUTKAN`, `FIKSASI`),
--      `onboarding_rsvp` (`BELUM_KONFIRMASI`, `HADIR`, `IZIN`), `onboarding_notes`.
-- 3. Keamanan & RBAC Ketat:
--    - `STAFF` diblokir total (`42501`) di seluruh RPC `recruitment_ops`.
--    - `STAFF_AHLI` hanya boleh mengakses porsi Oprec / notulensi wawancara & LGD
--      (tidak boleh menetapkan keputusan final `ACCEPTED`/`WAITLIST`/`REJECTED`,
--      tidak boleh menetapkan `allocation_status = 'FIKSASI'`, dan diblokir total
--      dari penilaian berkala staff & Farewell shortlist).
--    - RLS aktif penuh + `revoke all` + covering index di SELURUH FK (`0 unindexed FK`).
-- ============================================================================

-- 1. Tabel Bank Kode Soal LGD (`recruitment_ops.lgd_question_codes`)
create table if not exists recruitment_ops.lgd_question_codes (
  id uuid primary key default gen_random_uuid(),
  org_root_id uuid not null references public.workspaces(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  day_label text not null check (char_length(btrim(day_label)) between 1 and 40),
  question_code text not null check (char_length(btrim(question_code)) between 2 and 32),
  prompt_summary text not null check (char_length(btrim(prompt_summary)) between 5 and 1500),
  criteria_json jsonb not null default '[]'::jsonb check (
    jsonb_typeof(criteria_json) = 'array' and jsonb_array_length(criteria_json) <= 12
  ),
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp()
);

create index if not exists idx_lgd_codes_org_root_id
  on recruitment_ops.lgd_question_codes (org_root_id, day_label, question_code);
create index if not exists idx_lgd_codes_workspace_id
  on recruitment_ops.lgd_question_codes (workspace_id, is_active);
create index if not exists idx_lgd_codes_created_by
  on recruitment_ops.lgd_question_codes (created_by);
create unique index if not exists idx_lgd_codes_ws_code_unique
  on recruitment_ops.lgd_question_codes (workspace_id, lower(question_code));

alter table recruitment_ops.lgd_question_codes enable row level security;
revoke all on table recruitment_ops.lgd_question_codes from public, anon, authenticated;

-- 2. Perluasan Tabel `recruitment_ops.candidates`
alter table recruitment_ops.candidates
  add column if not exists berkas_score numeric(4, 2),
  add column if not exists berkas_status text not null default 'PENDING',
  add column if not exists division_asset_notes text,
  add column if not exists lgd_code text,
  add column if not exists interview_rubric_avg numeric(4, 2),
  add column if not exists allocation_status text not null default 'PENDING',
  add column if not exists onboarding_rsvp text not null default 'BELUM_KONFIRMASI',
  add column if not exists onboarding_notes text;

alter table recruitment_ops.candidates
  drop constraint if exists candidates_berkas_score_check,
  drop constraint if exists candidates_berkas_status_check,
  drop constraint if exists candidates_division_asset_notes_check,
  drop constraint if exists candidates_lgd_code_check,
  drop constraint if exists candidates_interview_rubric_avg_check,
  drop constraint if exists candidates_allocation_status_check,
  drop constraint if exists candidates_onboarding_rsvp_check,
  drop constraint if exists candidates_onboarding_notes_check;

alter table recruitment_ops.candidates
  add constraint candidates_berkas_score_check
    check (berkas_score is null or (berkas_score >= 0 and berkas_score <= 99.99)),
  add constraint candidates_berkas_status_check
    check (berkas_status in ('PENDING', 'LOLOS_BERKAS', 'GUGUR')),
  add constraint candidates_division_asset_notes_check
    check (division_asset_notes is null or char_length(btrim(division_asset_notes)) <= 500),
  add constraint candidates_lgd_code_check
    check (lgd_code is null or char_length(btrim(lgd_code)) between 2 and 32),
  add constraint candidates_interview_rubric_avg_check
    check (interview_rubric_avg is null or (interview_rubric_avg >= 1 and interview_rubric_avg <= 5)),
  add constraint candidates_allocation_status_check
    check (allocation_status in ('PENDING', 'DIPEREBUTKAN', 'FIKSASI')),
  add constraint candidates_onboarding_rsvp_check
    check (onboarding_rsvp in ('BELUM_KONFIRMASI', 'HADIR', 'IZIN')),
  add constraint candidates_onboarding_notes_check
    check (onboarding_notes is null or char_length(btrim(onboarding_notes)) <= 500);

-- 3. Perbarui `public.recruitment_overview` (tetap isolasi ketat STAFF & STAFF_AHLI)
create or replace function public.recruitment_overview(p_workspace uuid default null)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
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
    'lgd_codes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id,
        'workspace_id', l.workspace_id,
        'workspace_name', ws.name,
        'day_label', l.day_label,
        'question_code', l.question_code,
        'prompt_summary', l.prompt_summary,
        'criteria_json', l.criteria_json,
        'is_active', l.is_active,
        'created_by_name', case when l.created_by is not null then private.display_label(cp.full_name, cu.email) else null end,
        'can_delete', private.is_org_admin_position(aw.position),
        'updated_at', l.updated_at
      ) order by l.is_active desc, lower(l.day_label), lower(l.question_code), l.id)
      from recruitment_ops.lgd_question_codes l
      join private.accessible_workspaces_for(actor_id) aw
        on aw.workspace_id = l.workspace_id
        and aw.kind = 'ORGANISASI'
        and private.has_full_event_scope(aw.position)
      join public.workspaces ws on ws.id = l.workspace_id
      left join auth.users cu on cu.id = l.created_by
      left join public.profiles cp on cp.id = l.created_by
      where (p_workspace is null or l.workspace_id = p_workspace)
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
          c.berkas_score::float8 as berkas_score,
          c.berkas_status,
          c.division_asset_notes,
          c.lgd_code,
          c.interview_rubric_avg::float8 as interview_rubric_avg,
          c.allocation_status,
          c.onboarding_rsvp,
          c.onboarding_notes,
          c.interview_at,
          c.recommendation,
          c.score_commitment,
          c.score_communication,
          c.score_skill,
          c.score_teamwork,
          coalesce(
            c.interview_rubric_avg,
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
            end
          )::float8 as avg_score,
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

-- 4. Perbarui `public.recruitment_candidate_save` untuk Berkas, LGD, Sidang Perebutan, & Onboarding
create or replace function public.recruitment_candidate_save(p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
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
  v_berkas_score numeric(4, 2) := null;
  v_berkas_status text := upper(btrim(coalesce(p_input->>'berkas_status', 'PENDING')));
  v_asset_notes text := nullif(btrim(coalesce(p_input->>'division_asset_notes', '')), '');
  v_lgd_code text := nullif(upper(btrim(coalesce(p_input->>'lgd_code', ''))), '');
  v_rubric_avg numeric(4, 2) := null;
  v_alloc_status text := upper(btrim(coalesce(p_input->>'allocation_status', 'PENDING')));
  v_onboard_rsvp text := upper(btrim(coalesce(p_input->>'onboarding_rsvp', 'BELUM_KONFIRMASI')));
  v_onboard_notes text := nullif(btrim(coalesce(p_input->>'onboarding_notes', '')), '');
  v_interview_raw text := nullif(btrim(coalesce(p_input->>'interview_at', '')), '');
  v_interview_at timestamptz := null;
  v_rec_text text := nullif(upper(btrim(coalesce(p_input->>'recommendation', ''))), '');
  v_rec recruitment_ops.interview_recommendation := null;
  v_s_commit smallint := null;
  v_s_comm smallint := null;
  v_s_skill smallint := null;
  v_s_team smallint := null;
  v_score_count integer := 0;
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

  if v_berkas_status not in ('PENDING', 'LOLOS_BERKAS', 'GUGUR') then
    raise exception 'Status seleksi berkas tidak valid.';
  end if;
  if nullif(btrim(coalesce(p_input->>'berkas_score', '')), '') is not null then
    begin
      v_berkas_score := (btrim(p_input->>'berkas_score'))::numeric(4, 2);
    exception when others then
      raise exception 'Skor seleksi berkas harus angka antara 0 dan 99.99.';
    end;
    if v_berkas_score < 0 or v_berkas_score > 99.99 then
      raise exception 'Skor seleksi berkas harus antara 0 dan 99.99.';
    end if;
  end if;

  if v_asset_notes is not null and char_length(v_asset_notes) > 500 then
    raise exception 'Catatan ketersediaan alat/aset divisi maksimal 500 karakter.';
  end if;
  if v_lgd_code is not null and char_length(v_lgd_code) not between 2 and 32 then
    raise exception 'Kode soal LGD harus antara 2 dan 32 karakter.';
  end if;
  if v_alloc_status not in ('PENDING', 'DIPEREBUTKAN', 'FIKSASI') then
    raise exception 'Status sidang perebutan alokasi tidak valid.';
  end if;
  if v_alloc_status = 'FIKSASI' and not private.can_evaluate_unit_staff(v_pos) then
    raise exception 'Hanya Kasubdiv/Wakasubdiv ke atas yang dapat menetapkan status Fiksasi alokasi.' using errcode = '42501';
  end if;
  if v_onboard_rsvp not in ('BELUM_KONFIRMASI', 'HADIR', 'IZIN') then
    raise exception 'Status RSVP onboarding tidak valid.';
  end if;
  if v_onboard_notes is not null and char_length(v_onboard_notes) > 500 then
    raise exception 'Catatan onboarding maksimal 500 karakter.';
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
    v_score_count := v_score_count + 1;
  end if;
  if nullif(btrim(coalesce(p_input->>'score_communication', '')), '') is not null then
    v_s_comm := (p_input->>'score_communication')::smallint;
    if v_s_comm not between 1 and 5 then raise exception 'Skor komunikasi harus 1 sampai 5.'; end if;
    v_score_count := v_score_count + 1;
  end if;
  if nullif(btrim(coalesce(p_input->>'score_skill', '')), '') is not null then
    v_s_skill := (p_input->>'score_skill')::smallint;
    if v_s_skill not between 1 and 5 then raise exception 'Skor keahlian bidang harus 1 sampai 5.'; end if;
    v_score_count := v_score_count + 1;
  end if;
  if nullif(btrim(coalesce(p_input->>'score_teamwork', '')), '') is not null then
    v_s_team := (p_input->>'score_teamwork')::smallint;
    if v_s_team not between 1 and 5 then raise exception 'Skor kerja tim harus 1 sampai 5.'; end if;
    v_score_count := v_score_count + 1;
  end if;

  if v_score_count > 0 then
    v_rubric_avg := round((
      coalesce(v_s_commit, 0)
      + coalesce(v_s_comm, 0)
      + coalesce(v_s_skill, 0)
      + coalesce(v_s_team, 0)
    )::numeric / v_score_count, 2);
  elsif nullif(btrim(coalesce(p_input->>'interview_rubric_avg', '')), '') is not null then
    begin
      v_rubric_avg := (btrim(p_input->>'interview_rubric_avg'))::numeric(4, 2);
    exception when others then
      raise exception 'Rata-rata rubrik wawancara harus antara 1 dan 5.';
    end;
    if v_rubric_avg < 1 or v_rubric_avg > 5 then
      raise exception 'Rata-rata rubrik wawancara harus antara 1 dan 5.';
    end if;
  end if;

  if char_length(v_minutes) > 6000 then
    raise exception 'Notulensi wawancara maksimal 6000 karakter.';
  end if;

  if v_id is null then
    insert into recruitment_ops.candidates (
      org_root_id, target_workspace_id, secondary_workspace_id,
      full_name, nrp, email, department, batch_year, portfolio_url,
      stage, berkas_score, berkas_status, division_asset_notes, lgd_code,
      interview_rubric_avg, allocation_status, onboarding_rsvp, onboarding_notes,
      interview_at, recommendation,
      score_commitment, score_communication, score_skill, score_teamwork,
      minutes_notes, strengths, concerns, decision_note,
      interviewer_id, decided_by, decided_at
    ) values (
      v_org_root, v_target_ws, v_secondary_ws,
      v_name, v_nrp, v_email, v_dept, v_batch, v_portfolio,
      v_stage, v_berkas_score, v_berkas_status, v_asset_notes, v_lgd_code,
      v_rubric_avg, v_alloc_status, v_onboard_rsvp, v_onboard_notes,
      v_interview_at, v_rec,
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
        berkas_score = v_berkas_score,
        berkas_status = v_berkas_status,
        division_asset_notes = v_asset_notes,
        lgd_code = v_lgd_code,
        interview_rubric_avg = v_rubric_avg,
        allocation_status = v_alloc_status,
        onboarding_rsvp = v_onboard_rsvp,
        onboarding_notes = v_onboard_notes,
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

-- 5. RPC Simpan / Hapus Bank Kode Soal LGD (`public.recruitment_lgd_code_save`)
create or replace function public.recruitment_lgd_code_save(p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  v_action text := upper(btrim(coalesce(p_input->>'action', 'SAVE')));
  v_id uuid := null;
  v_workspace_id uuid;
  v_org_root uuid;
  v_pos public.organization_position;
  v_existing recruitment_ops.lgd_question_codes;

  v_day_label text := btrim(coalesce(p_input->>'day_label', ''));
  v_code text := upper(btrim(coalesce(p_input->>'question_code', '')));
  v_prompt text := btrim(coalesce(p_input->>'prompt_summary', ''));
  v_criteria jsonb := coalesce(p_input->'criteria_json', '[]'::jsonb);
  v_is_active boolean := case
    when p_input ? 'is_active' then lower(btrim(coalesce(p_input->>'is_active', 'true'))) <> 'false'
    else true
  end;
  v_saved_id uuid;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  if p_input is null or jsonb_typeof(p_input) <> 'object' then
    raise exception 'Format kode soal LGD tidak valid.';
  end if;

  if nullif(btrim(coalesce(p_input->>'id', '')), '') is not null then
    begin
      v_id := btrim(p_input->>'id')::uuid;
    exception when invalid_text_representation then
      raise exception 'ID kode soal LGD tidak valid.';
    end;
  end if;

  if v_action = 'DELETE' then
    if v_id is null then
      raise exception 'ID kode soal LGD wajib diisi untuk menghapus.';
    end if;
    select * into v_existing from recruitment_ops.lgd_question_codes where id = v_id;
    if not found then
      raise exception 'Kode soal LGD tidak ditemukan.';
    end if;
    select em.position into v_pos
    from private.effective_membership(v_existing.workspace_id, actor_id) em
    where em.workspace_kind = 'ORGANISASI';
    if not found or not private.is_org_admin_position(v_pos) then
      raise exception 'Hanya PO, BPH, Kadiv, atau Wakadiv yang dapat menghapus kode soal LGD.' using errcode = '42501';
    end if;
    delete from recruitment_ops.lgd_question_codes where id = v_id returning id into v_saved_id;
    return v_saved_id;
  end if;

  begin
    v_workspace_id := nullif(btrim(coalesce(p_input->>'workspace_id', '')), '')::uuid;
  exception when invalid_text_representation then
    raise exception 'ID unit workspace tidak valid.';
  end;

  if v_workspace_id is null then
    raise exception 'Pilih unit organisasi pemilik bank soal LGD.';
  end if;

  select em.position into v_pos
  from private.effective_membership(v_workspace_id, actor_id) em
  where em.workspace_kind = 'ORGANISASI';

  if not found or not private.has_full_event_scope(v_pos) then
    raise exception 'Akses bank soal LGD hanya tersedia untuk Staff Ahli ke atas.' using errcode = '42501';
  end if;

  v_org_root := private.org_root_for(v_workspace_id);
  if v_org_root is null then
    raise exception 'Unit organisasi tidak valid.';
  end if;

  if char_length(v_day_label) not between 1 and 40 then
    raise exception 'Label hari LGD harus antara 1 dan 40 karakter.';
  end if;
  if char_length(v_code) not between 2 and 32 then
    raise exception 'Kode soal LGD harus antara 2 dan 32 karakter.';
  end if;
  if char_length(v_prompt) not between 5 and 1500 then
    raise exception 'Ringkasan kasus soal LGD harus antara 5 dan 1500 karakter.';
  end if;
  if jsonb_typeof(v_criteria) <> 'array' or jsonb_array_length(v_criteria) > 12 then
    raise exception 'Format rubrik kriteria LGD tidak valid (maksimal 12 kriteria).';
  end if;

  if v_id is null then
    insert into recruitment_ops.lgd_question_codes (
      org_root_id, workspace_id, day_label, question_code,
      prompt_summary, criteria_json, is_active, created_by
    ) values (
      v_org_root, v_workspace_id, v_day_label, v_code,
      v_prompt, v_criteria, v_is_active, actor_id
    )
    returning id into v_saved_id;
  else
    select * into v_existing from recruitment_ops.lgd_question_codes where id = v_id;
    if not found then
      raise exception 'Kode soal LGD tidak ditemukan.';
    end if;
    if not exists (
      select 1 from private.effective_membership(v_existing.workspace_id, actor_id) em
      where em.workspace_kind = 'ORGANISASI' and private.has_full_event_scope(em.position)
    ) then
      raise exception 'Anda tidak memiliki wewenang mengubah kode soal LGD ini.' using errcode = '42501';
    end if;

    update recruitment_ops.lgd_question_codes
    set workspace_id = v_workspace_id,
        day_label = v_day_label,
        question_code = v_code,
        prompt_summary = v_prompt,
        criteria_json = v_criteria,
        is_active = v_is_active,
        updated_at = statement_timestamp()
    where id = v_id
    returning id into v_saved_id;
  end if;

  return v_saved_id;
end;
$$;

revoke all on function
  public.recruitment_overview(uuid),
  public.recruitment_candidate_save(jsonb),
  public.recruitment_lgd_code_save(jsonb)
  from public, anon, authenticated;

grant execute on function
  public.recruitment_overview(uuid),
  public.recruitment_candidate_save(jsonb),
  public.recruitment_lgd_code_save(jsonb)
  to authenticated;
