-- ============================================================================
-- Migrasi 32 (Fase E / Wave 2):
--   1. Audit Checklist Berkas SPJ Offline (7 syarat) vs Online (4 syarat)
--      pada `finance.fund_disbursement_requests` + gerbang validasi di
--      `public.finance_disbursement_save` sebelum status VERIFIED / SETTLED.
--   2. Direktori 40 Departemen, Red Zone Lab, Ketersediaan TOA, Google Maps,
--      & Daftar Prodi pada `ops_core.venue_allocations`.
--   3. Tracking End-to-End Narasumber, Moderator, & Kesiapan Materi ODL
--      (Surat Undangan, PPT Materi, Backup HMD, Bank Soal Pre/Post-Test)
--      pada `ops_core.stakeholder_directory`.
--
-- Invarian Keamanan:
-- - Seluruh fungsi RPC tetap `SECURITY DEFINER` + `set search_path = public, pg_temp`.
-- - Schema `finance` tetap memblokir total `STAFF` & `STAFF_AHLI` (`42501`).
-- - Tidak ada tabel baru tanpa RLS; 0 unindexed FK terjaga penuh.
-- ============================================================================

-- ============================================================================
-- 1. AUDIT CHECKLIST SPJ OFFLINE VS ONLINE (`finance.fund_disbursement_requests`)
-- ============================================================================

alter table finance.fund_disbursement_requests
  add column if not exists purchase_channel text not null default 'OFFLINE',
  add column if not exists spj_checklist jsonb not null default '{}'::jsonb;

alter table finance.fund_disbursement_requests
  drop constraint if exists fund_disbursement_purchase_channel_check,
  drop constraint if exists fund_disbursement_spj_checklist_check;

alter table finance.fund_disbursement_requests
  add constraint fund_disbursement_purchase_channel_check
    check (purchase_channel in ('OFFLINE', 'ONLINE')),
  add constraint fund_disbursement_spj_checklist_check
    check (jsonb_typeof(spj_checklist) = 'object' and octet_length(spj_checklist::text) <= 2048);

-- Fungsi helper internal untuk mengevaluasi kelengkapan berkas SPJ Offline (7) vs Online (4)
create or replace function finance.spj_missing_items(p_channel text, p_checklist jsonb)
returns text[]
language plpgsql immutable
set search_path = public, pg_temp
as $$
declare
  v_chk jsonb := coalesce(p_checklist, '{}'::jsonb);
  v_missing text[] := '{}'::text[];
begin
  if upper(coalesce(p_channel, 'OFFLINE')) = 'ONLINE' then
    if coalesce((v_chk->>'has_gps_activity_photo')::boolean, false) is not true then
      v_missing := array_append(v_missing, 'Foto GPS Cam kegiatan');
    end if;
    if coalesce((v_chk->>'has_gps_item_photo')::boolean, false) is not true then
      v_missing := array_append(v_missing, 'Foto GPS Cam barang');
    end if;
    if coalesce((v_chk->>'has_courier_tracking_photo')::boolean, false) is not true then
      v_missing := array_append(v_missing, 'Foto perjalanan kurir');
    end if;
    if coalesce((v_chk->>'has_online_invoice')::boolean, false) is not true then
      v_missing := array_append(v_missing, 'Invoice/faktur pembelian online');
    end if;
  else
    if coalesce((v_chk->>'has_priced_receipt')::boolean, false) is not true then
      v_missing := array_append(v_missing, 'Nota bernominal');
    end if;
    if coalesce((v_chk->>'has_blank_receipt')::boolean, false) is not true then
      v_missing := array_append(v_missing, 'Nota kosong kedua');
    end if;
    if coalesce((v_chk->>'has_store_stamp_header')::boolean, false) is not true then
      v_missing := array_append(v_missing, 'Kop & stempel toko');
    end if;
    if coalesce((v_chk->>'has_gps_activity_photo')::boolean, false) is not true then
      v_missing := array_append(v_missing, 'Foto GPS Cam kegiatan');
    end if;
    if coalesce((v_chk->>'has_gps_item_photo')::boolean, false) is not true then
      v_missing := array_append(v_missing, 'Foto GPS Cam barang');
    end if;
    if coalesce((v_chk->>'has_gps_usage_photo')::boolean, false) is not true then
      v_missing := array_append(v_missing, 'Foto GPS Cam penggunaan');
    end if;
    if coalesce((v_chk->>'has_pkp_or_non_pkp_letter')::boolean, false) is not true then
      v_missing := array_append(v_missing, 'Surat Pernyataan PKP (+ NPWP/E-Faktur) atau Non-PKP berstempel basah & materai');
    end if;
  end if;

  return v_missing;
end;
$$;

revoke all on function finance.spj_missing_items(text, jsonb) from public, anon, authenticated;

-- Perbarui `public.finance_disbursement_list` untuk mengekspos kanal & status checklist SPJ
create or replace function public.finance_disbursement_list(p_workspace uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  actor_position public.organization_position := finance.require_position(p_workspace);
  v_can_verify boolean;
begin
  if not private.can_access_finance(actor_position) then
    raise exception 'Akses pengajuan dana dan SPJ hanya tersedia untuk Kasubdiv/Wakasubdiv ke atas.' using errcode = '42501';
  end if;

  v_can_verify := private.is_org_admin_position(actor_position) or actor_position = 'OWNER';

  return jsonb_build_object(
    'can_verify', v_can_verify,
    'summary', (
      select jsonb_build_object(
        'total_count', count(*)::integer,
        'active_count', count(*) filter (where status <> 'REJECTED')::integer,
        'pending_spj_count', count(*) filter (where status in ('DISBURSED', 'SPJ_SUBMITTED'))::integer,
        'settled_count', count(*) filter (where status = 'SETTLED')::integer,
        'total_planned_rab', trim_scale(coalesce(sum(planned_rab_amount) filter (where status <> 'REJECTED'), 0))::text,
        'total_requested', trim_scale(coalesce(sum(requested_amount) filter (where status <> 'REJECTED'), 0))::text,
        'total_realized', trim_scale(coalesce(sum(realized_amount) filter (where status <> 'REJECTED'), 0))::text,
        'variance_rab_vs_realized', trim_scale(
          coalesce(sum(planned_rab_amount - realized_amount) filter (where status <> 'REJECTED'), 0)
        )::text,
        'by_sub_event', coalesce((
          select jsonb_agg(jsonb_build_object(
            'sub_event_label', grp.sub_event_label,
            'item_count', grp.item_count,
            'planned_rab', trim_scale(grp.planned_rab)::text,
            'requested', trim_scale(grp.requested)::text,
            'realized', trim_scale(grp.realized)::text,
            'variance', trim_scale(grp.planned_rab - grp.realized)::text
          ) order by lower(grp.sub_event_label))
          from (
            select
              sub_event_label,
              count(*)::integer as item_count,
              coalesce(sum(planned_rab_amount), 0) as planned_rab,
              coalesce(sum(requested_amount), 0) as requested,
              coalesce(sum(realized_amount), 0) as realized
            from finance.fund_disbursement_requests
            where workspace_id = p_workspace
              and status <> 'REJECTED'
            group by sub_event_label
          ) grp
        ), '[]'::jsonb)
      )
      from finance.fund_disbursement_requests
      where workspace_id = p_workspace
    ),
    'items', coalesce((
      select jsonb_agg(item_row order by item_row.updated_at desc, item_row.created_at desc, item_row.id desc)
      from (
        select
          d.id,
          d.workspace_id,
          d.budget_id,
          b.name as budget_name,
          d.sub_event_label,
          d.item_name,
          d.purchase_category,
          d.purchase_channel,
          d.spj_checklist,
          (case when d.purchase_channel = 'ONLINE' then 4 else 7 end) as spj_required_count,
          ((case when d.purchase_channel = 'ONLINE' then 4 else 7 end) - cardinality(finance.spj_missing_items(d.purchase_channel, d.spj_checklist))) as spj_completed_count,
          (cardinality(finance.spj_missing_items(d.purchase_channel, d.spj_checklist)) = 0) as spj_complete,
          d.disbursement_method,
          trim_scale(d.planned_rab_amount)::text as planned_rab_amount,
          trim_scale(d.requested_amount)::text as requested_amount,
          trim_scale(d.realized_amount)::text as realized_amount,
          trim_scale(d.planned_rab_amount - d.realized_amount)::text as variance_amount,
          d.needed_on_date,
          d.spj_due_date,
          d.mou_drive_url,
          d.spj_folder_drive_url,
          d.documents_verified,
          d.status,
          d.submission_code,
          d.notes,
          d.requested_by,
          private.display_label(req_prof.full_name, req_user.email) as requester_name,
          d.verified_by,
          case
            when d.verified_by is not null then private.display_label(ver_prof.full_name, ver_user.email)
            else null
          end as verifier_name,
          d.created_at,
          d.updated_at
        from finance.fund_disbursement_requests d
        left join finance.budgets b on b.id = d.budget_id
        join auth.users req_user on req_user.id = d.requested_by
        left join public.profiles req_prof on req_prof.id = d.requested_by
        left join auth.users ver_user on ver_user.id = d.verified_by
        left join public.profiles ver_prof on ver_prof.id = d.verified_by
        where d.workspace_id = p_workspace
        order by d.updated_at desc, d.created_at desc, d.id desc
        limit 200
      ) as item_row
    ), '[]'::jsonb)
  );
end;
$$;

-- Perbarui `public.finance_disbursement_save` dengan validasi syarat SPJ Offline/Online 100%
create or replace function public.finance_disbursement_save(p_workspace uuid, p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  actor_position public.organization_position := finance.require_position(p_workspace);
  v_is_admin boolean;
  v_action text := upper(btrim(coalesce(p_input->>'action', 'SAVE')));
  v_id uuid := null;
  v_budget_id uuid := null;
  v_existing finance.fund_disbursement_requests;

  v_sub_event_label text := btrim(coalesce(p_input->>'sub_event_label', ''));
  v_item_name text := btrim(coalesce(p_input->>'item_name', ''));
  v_purchase_category text := upper(btrim(coalesce(p_input->>'purchase_category', 'INTERNAL_OPERATIONAL')));
  v_purchase_channel text := upper(btrim(coalesce(p_input->>'purchase_channel', 'OFFLINE')));
  v_raw_checklist jsonb := coalesce(p_input->'spj_checklist', '{}'::jsonb);
  v_clean_checklist jsonb := '{}'::jsonb;
  v_missing_spj text[];
  v_disbursement_method text := upper(btrim(coalesce(p_input->>'disbursement_method', 'PENGAJUAN_DANA')));
  v_planned_rab numeric(14, 2) := 0;
  v_requested numeric(14, 2) := 0;
  v_realized numeric(14, 2) := 0;
  v_needed_raw text := nullif(btrim(coalesce(p_input->>'needed_on_date', '')), '');
  v_spj_due_raw text := nullif(btrim(coalesce(p_input->>'spj_due_date', '')), '');
  v_needed_on_date date := null;
  v_spj_due_date date := null;
  v_mou_url text := nullif(btrim(coalesce(p_input->>'mou_drive_url', '')), '');
  v_spj_url text := nullif(btrim(coalesce(p_input->>'spj_folder_drive_url', '')), '');
  v_docs_verified boolean := coalesce(lower(btrim(coalesce(p_input->>'documents_verified', 'false'))) = 'true', false);
  v_status text := upper(btrim(coalesce(p_input->>'status', 'SUBMITTED')));
  v_code text := nullif(upper(btrim(coalesce(p_input->>'submission_code', ''))), '');
  v_notes text := nullif(btrim(coalesce(p_input->>'notes', '')), '');
  v_saved_id uuid;
begin
  if not private.can_access_finance(actor_position) then
    raise exception 'Pengelolaan pengajuan dana dan SPJ hanya tersedia untuk Kasubdiv/Wakasubdiv ke atas.' using errcode = '42501';
  end if;

  if p_input is null or jsonb_typeof(p_input) <> 'object' then
    raise exception 'Format data pengajuan dana tidak valid.';
  end if;

  v_is_admin := private.is_org_admin_position(actor_position) or actor_position = 'OWNER';

  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text, 202828));

  if nullif(btrim(coalesce(p_input->>'id', '')), '') is not null then
    begin
      v_id := btrim(p_input->>'id')::uuid;
    exception when invalid_text_representation then
      raise exception 'ID pengajuan dana tidak valid.';
    end;
  end if;

  if v_action = 'DELETE' then
    if not v_is_admin then
      raise exception 'Hanya PO, BPH, Kadiv, atau Wakadiv yang dapat menghapus pengajuan dana.' using errcode = '42501';
    end if;
    if v_id is null then
      raise exception 'ID pengajuan dana wajib diisi untuk menghapus.';
    end if;
    delete from finance.fund_disbursement_requests
    where workspace_id = p_workspace and id = v_id
    returning id into v_saved_id;
    if not found then
      raise exception 'Pengajuan dana tidak ditemukan.';
    end if;
    return v_saved_id;
  end if;

  if nullif(btrim(coalesce(p_input->>'budget_id', '')), '') is not null then
    begin
      v_budget_id := btrim(p_input->>'budget_id')::uuid;
    exception when invalid_text_representation then
      raise exception 'ID anggaran RAB tidak valid.';
    end;
    if not exists (
      select 1 from finance.budgets b
      where b.workspace_id = p_workspace and b.id = v_budget_id
    ) then
      raise exception 'Anggaran RAB tidak ditemukan pada workspace ini.';
    end if;
  end if;

  if char_length(v_sub_event_label) not between 1 and 120 then
    raise exception 'Label sub-event atau divisi harus antara 1 dan 120 karakter.';
  end if;

  if char_length(v_item_name) not between 2 and 160 then
    raise exception 'Nama item pengajuan harus antara 2 dan 160 karakter.';
  end if;

  if v_purchase_category not in (
    'PKP_OFFLINE_UNDER_10M', 'PKP_OFFLINE_OVER_10M', 'NON_PKP', 'VENDOR', 'INTERNAL_OPERATIONAL'
  ) then
    raise exception 'Kategori pembelian/pajak tidak valid.';
  end if;

  if v_purchase_channel not in ('OFFLINE', 'ONLINE') then
    raise exception 'Kanal pembelian harus OFFLINE atau ONLINE.';
  end if;

  if jsonb_typeof(v_raw_checklist) <> 'object' then
    raise exception 'Format checklist berkas SPJ tidak valid.';
  end if;

  -- Sanitasi hanya kunci checklist SPJ yang resmi
  v_clean_checklist := jsonb_build_object(
    'has_priced_receipt', coalesce(lower(btrim(coalesce(v_raw_checklist->>'has_priced_receipt', 'false'))) = 'true', false),
    'has_blank_receipt', coalesce(lower(btrim(coalesce(v_raw_checklist->>'has_blank_receipt', 'false'))) = 'true', false),
    'has_store_stamp_header', coalesce(lower(btrim(coalesce(v_raw_checklist->>'has_store_stamp_header', 'false'))) = 'true', false),
    'has_gps_activity_photo', coalesce(lower(btrim(coalesce(v_raw_checklist->>'has_gps_activity_photo', 'false'))) = 'true', false),
    'has_gps_item_photo', coalesce(lower(btrim(coalesce(v_raw_checklist->>'has_gps_item_photo', 'false'))) = 'true', false),
    'has_gps_usage_photo', coalesce(lower(btrim(coalesce(v_raw_checklist->>'has_gps_usage_photo', 'false'))) = 'true', false),
    'has_pkp_or_non_pkp_letter', coalesce(lower(btrim(coalesce(v_raw_checklist->>'has_pkp_or_non_pkp_letter', 'false'))) = 'true', false),
    'has_courier_tracking_photo', coalesce(lower(btrim(coalesce(v_raw_checklist->>'has_courier_tracking_photo', 'false'))) = 'true', false),
    'has_online_invoice', coalesce(lower(btrim(coalesce(v_raw_checklist->>'has_online_invoice', 'false'))) = 'true', false)
  );

  if v_disbursement_method not in ('PENGAJUAN_DANA', 'REIMBURSE', 'DP_PELUNASAN') then
    raise exception 'Metode pencairan dana tidak valid.';
  end if;

  if v_status not in ('DRAFT', 'SUBMITTED', 'VERIFIED', 'DISBURSED', 'SPJ_SUBMITTED', 'SETTLED', 'REJECTED') then
    raise exception 'Status pengajuan dana tidak valid.';
  end if;

  if not v_is_admin and (
    v_status in ('VERIFIED', 'DISBURSED', 'SETTLED', 'REJECTED')
    or v_docs_verified
  ) then
    raise exception 'Hanya PO, BPH, Kadiv, atau Wakadiv yang dapat memverifikasi, menurunkan dana, menyelesaikan SPJ, atau menolak pengajuan.' using errcode = '42501';
  end if;

  -- Jika status dinaikkan ke VERIFIED atau SETTLED, seluruh syarat checklist SPJ kanal terkait wajib 100% lengkap
  if v_status in ('VERIFIED', 'SETTLED') then
    v_missing_spj := finance.spj_missing_items(v_purchase_channel, v_clean_checklist);
    if cardinality(v_missing_spj) > 0 then
      raise exception 'Status % ditolak karena checklist berkas SPJ (%) belum lengkap. Syarat yang masih kurang: %.',
        v_status,
        v_purchase_channel,
        array_to_string(v_missing_spj, '; ');
    end if;
  end if;

  begin
    if nullif(btrim(coalesce(p_input->>'planned_rab_amount', '')), '') is not null then
      v_planned_rab := (btrim(p_input->>'planned_rab_amount'))::numeric(14, 2);
    end if;
    v_requested := (btrim(coalesce(p_input->>'requested_amount', '0')))::numeric(14, 2);
    if nullif(btrim(coalesce(p_input->>'realized_amount', '')), '') is not null then
      v_realized := (btrim(p_input->>'realized_amount'))::numeric(14, 2);
    end if;
  exception when others then
    raise exception 'Format nominal RAB, pengajuan, atau realisasi tidak valid.';
  end;

  if v_planned_rab < 0 or v_requested <= 0 or v_realized < 0 then
    raise exception 'Nominal pengajuan harus lebih dari Rp 0, sedangkan RAB dan realisasi tidak boleh negatif.';
  end if;

  if v_needed_raw is not null then
    if v_needed_raw !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception 'Format tanggal butuh dana harus YYYY-MM-DD.';
    end if;
    v_needed_on_date := v_needed_raw::date;
  end if;

  if v_spj_due_raw is not null then
    if v_spj_due_raw !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception 'Format tenggat SPJ harus YYYY-MM-DD.';
    end if;
    v_spj_due_date := v_spj_due_raw::date;
  end if;

  if v_mou_url is not null and (
    char_length(v_mou_url) > 500
    or v_mou_url !~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
  ) then
    raise exception 'Tautan MoU/penawaran harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.';
  end if;

  if v_spj_url is not null and (
    char_length(v_spj_url) > 500
    or v_spj_url !~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
  ) then
    raise exception 'Tautan folder SPJ harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.';
  end if;

  if v_notes is not null and char_length(v_notes) > 1000 then
    raise exception 'Catatan pengajuan dana maksimal 1000 karakter.';
  end if;

  if v_code is not null and char_length(v_code) not between 3 and 48 then
    raise exception 'Kode pengajuan harus antara 3 dan 48 karakter.';
  end if;

  if v_id is null then
    if v_code is null then
      v_code := 'PD-'
        || to_char((statement_timestamp() at time zone 'Asia/Jakarta'), 'YYYYMM')
        || '-'
        || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    end if;

    insert into finance.fund_disbursement_requests (
      workspace_id,
      budget_id,
      requested_by,
      verified_by,
      sub_event_label,
      item_name,
      purchase_category,
      purchase_channel,
      spj_checklist,
      disbursement_method,
      planned_rab_amount,
      requested_amount,
      realized_amount,
      needed_on_date,
      spj_due_date,
      mou_drive_url,
      spj_folder_drive_url,
      documents_verified,
      status,
      submission_code,
      notes
    ) values (
      p_workspace,
      v_budget_id,
      actor_id,
      case when v_is_admin and (v_docs_verified or v_status in ('VERIFIED', 'DISBURSED', 'SETTLED', 'REJECTED')) then actor_id else null end,
      v_sub_event_label,
      v_item_name,
      v_purchase_category,
      v_purchase_channel,
      v_clean_checklist,
      v_disbursement_method,
      v_planned_rab,
      v_requested,
      v_realized,
      v_needed_on_date,
      v_spj_due_date,
      v_mou_url,
      v_spj_url,
      v_docs_verified,
      v_status,
      v_code,
      v_notes
    )
    returning id into v_saved_id;
  else
    select * into v_existing
    from finance.fund_disbursement_requests
    where workspace_id = p_workspace and id = v_id;

    if not found then
      raise exception 'Pengajuan dana tidak ditemukan.';
    end if;

    if not v_is_admin and v_existing.status in ('SETTLED', 'REJECTED') then
      raise exception 'Pengajuan dana yang sudah final tidak dapat diubah oleh non-admin.' using errcode = '42501';
    end if;

    update finance.fund_disbursement_requests
    set budget_id = v_budget_id,
        sub_event_label = v_sub_event_label,
        item_name = v_item_name,
        purchase_category = v_purchase_category,
        purchase_channel = v_purchase_channel,
        spj_checklist = v_clean_checklist,
        disbursement_method = v_disbursement_method,
        planned_rab_amount = v_planned_rab,
        requested_amount = v_requested,
        realized_amount = v_realized,
        needed_on_date = v_needed_on_date,
        spj_due_date = v_spj_due_date,
        mou_drive_url = v_mou_url,
        spj_folder_drive_url = v_spj_url,
        documents_verified = case when v_is_admin then v_docs_verified else documents_verified end,
        status = v_status,
        submission_code = coalesce(v_code, submission_code),
        notes = v_notes,
        verified_by = case
          when v_is_admin and (v_docs_verified or v_status in ('VERIFIED', 'DISBURSED', 'SETTLED', 'REJECTED')) then actor_id
          else verified_by
        end,
        updated_at = statement_timestamp()
    where workspace_id = p_workspace and id = v_id
    returning id into v_saved_id;
  end if;

  return v_saved_id;
end;
$$;

-- ============================================================================
-- 2. DIREKTORI 40 DEPARTEMEN, RED ZONE LAB, & TOA (`ops_core.venue_allocations`)
-- ============================================================================

alter table ops_core.venue_allocations
  add column if not exists hmd_name text,
  add column if not exists study_programs text[] not null default '{}'::text[],
  add column if not exists maps_url text,
  add column if not exists red_zone_notes text,
  add column if not exists toa_available boolean not null default false,
  add column if not exists max_group_capacity integer not null default 50;

alter table ops_core.venue_allocations
  drop constraint if exists venue_allocations_hmd_name_check,
  drop constraint if exists venue_allocations_study_programs_check,
  drop constraint if exists venue_allocations_maps_url_check,
  drop constraint if exists venue_allocations_red_zone_notes_check,
  drop constraint if exists venue_allocations_max_group_capacity_check;

alter table ops_core.venue_allocations
  add constraint venue_allocations_hmd_name_check
    check (hmd_name is null or char_length(btrim(hmd_name)) <= 80),
  add constraint venue_allocations_study_programs_check
    check (cardinality(study_programs) <= 20),
  add constraint venue_allocations_maps_url_check
    check (
      maps_url is null
      or (
        char_length(maps_url) <= 500
        and maps_url ~* '^https://(maps\.app\.goo\.gl/|goo\.gl/maps/|www\.google\.com/maps|maps\.google\.com/)'
      )
    ),
  add constraint venue_allocations_red_zone_notes_check
    check (red_zone_notes is null or char_length(btrim(red_zone_notes)) <= 1000),
  add constraint venue_allocations_max_group_capacity_check
    check (max_group_capacity between 1 and 5000);

-- ============================================================================
-- 3. LIFECYCLE NARASUMBER, MODERATOR, & MATERI ODL (`ops_core.stakeholder_directory`)
-- ============================================================================

alter table ops_core.stakeholder_directory
  add column if not exists contact_status text not null default 'BELUM_DIHUBUNGI',
  add column if not exists invitation_letter_url text,
  add column if not exists material_ppt_url text,
  add column if not exists backup_speaker_available boolean not null default false,
  add column if not exists prepost_quiz_url text,
  add column if not exists quiz_ready boolean not null default false;

alter table ops_core.stakeholder_directory
  drop constraint if exists stakeholder_directory_contact_status_check,
  drop constraint if exists stakeholder_directory_invitation_letter_url_check,
  drop constraint if exists stakeholder_directory_material_ppt_url_check,
  drop constraint if exists stakeholder_directory_prepost_quiz_url_check;

alter table ops_core.stakeholder_directory
  add constraint stakeholder_directory_contact_status_check
    check (contact_status in ('BELUM_DIHUBUNGI', 'DIHUBUNGI', 'KONFIRMASI_HADIR', 'PERLU_BACKUP')),
  add constraint stakeholder_directory_invitation_letter_url_check
    check (
      invitation_letter_url is null
      or (
        char_length(invitation_letter_url) <= 500
        and invitation_letter_url ~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
      )
    ),
  add constraint stakeholder_directory_material_ppt_url_check
    check (
      material_ppt_url is null
      or (
        char_length(material_ppt_url) <= 500
        and material_ppt_url ~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
      )
    ),
  add constraint stakeholder_directory_prepost_quiz_url_check
    check (
      prepost_quiz_url is null
      or (
        char_length(prepost_quiz_url) <= 500
        and prepost_quiz_url ~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com|forms\.gle|app\.wooclap\.com)/'
      )
    );

-- Backfill `contact_status` dari `confirmation_status` lama agar konsisten
update ops_core.stakeholder_directory
set contact_status = case confirmation_status
  when 'TERKONFIRMASI' then 'KONFIRMASI_HADIR'
  when 'BERHALANGAN' then 'PERLU_BACKUP'
  when 'DIHUBUNGI' then 'DIHUBUNGI'
  else 'BELUM_DIHUBUNGI'
end
where contact_status = 'BELUM_DIHUBUNGI'
  and confirmation_status <> 'BELUM_DIHUBUNGI';

-- ============================================================================
-- 4. PERBARUI RPC `public.ops_overview`, `ops_venue_save`, `ops_assistance_save`, `handoff_snapshot`
-- ============================================================================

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
        'hmd_name', v.hmd_name,
        'study_programs', coalesce(to_jsonb(v.study_programs), '[]'::jsonb),
        'sub_event_type', v.sub_event_type,
        'primary_room', v.primary_room,
        'backup_room', v.backup_room,
        'capacity', v.capacity,
        'max_group_capacity', v.max_group_capacity,
        'can_enter_lab', v.can_enter_lab,
        'requires_ppe', v.requires_ppe,
        'toa_available', v.toa_available,
        'maps_url', v.maps_url,
        'red_zone_notes', v.red_zone_notes,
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
        'contact_status', st.contact_status,
        'invitation_letter_url', st.invitation_letter_url,
        'material_ppt_url', st.material_ppt_url,
        'backup_speaker_available', st.backup_speaker_available,
        'prepost_quiz_url', st.prepost_quiz_url,
        'quiz_ready', st.quiz_ready,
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

-- Perbarui `public.ops_venue_save` untuk HMD, Prodi, Maps, Red Zone, TOA, & Max Group Capacity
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
  v_hmd text := nullif(btrim(coalesce(p_input->>'hmd_name', '')), '');
  v_study_programs text[] := '{}'::text[];
  v_maps_url text := nullif(btrim(coalesce(p_input->>'maps_url', '')), '');
  v_red_zone text := nullif(btrim(coalesce(p_input->>'red_zone_notes', '')), '');
  v_toa_available boolean := coalesce(lower(btrim(coalesce(p_input->>'toa_available', 'false'))) = 'true', false);
  v_max_group_raw text := nullif(btrim(coalesce(p_input->>'max_group_capacity', '')), '');
  v_max_group integer := 50;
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
  if v_hmd is not null and char_length(v_hmd) > 80 then
    raise exception 'Nama HMD maksimal 80 karakter.';
  end if;
  if p_input ? 'study_programs' and p_input->'study_programs' is not null then
    if jsonb_typeof(p_input->'study_programs') = 'array' then
      select coalesce(array_agg(cleaned), '{}'::text[]) into v_study_programs
      from (
        select btrim(val) as cleaned
        from jsonb_array_elements_text(p_input->'study_programs') as t(val)
        where char_length(btrim(val)) between 1 and 120
      ) s;
      if cardinality(v_study_programs) > 20 then
        raise exception 'Daftar program studi maksimal 20 item per departemen.';
      end if;
    elsif jsonb_typeof(p_input->'study_programs') <> 'null' then
      raise exception 'Format daftar program studi tidak valid.';
    end if;
  end if;
  if v_maps_url is not null and (
    char_length(v_maps_url) > 500
    or v_maps_url !~* '^https://(maps\.app\.goo\.gl/|goo\.gl/maps/|www\.google\.com/maps|maps\.google\.com/)'
  ) then
    raise exception 'Tautan peta titik kumpul harus menggunakan Google Maps HTTPS resmi.';
  end if;
  if v_red_zone is not null and char_length(v_red_zone) > 1000 then
    raise exception 'Catatan Red Zone / area terlarang maksimal 1000 karakter.';
  end if;
  if v_max_group_raw is not null then
    if v_max_group_raw !~ '^[0-9]{1,4}$' then
      raise exception 'Batas peserta per kloter harus berupa angka bulat positif.';
    end if;
    v_max_group := v_max_group_raw::integer;
    if v_max_group < 1 or v_max_group > 5000 then
      raise exception 'Batas peserta per kloter harus antara 1 dan 5000 orang.';
    end if;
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
      workspace_id, faculty_code, department_name, hmd_name, study_programs,
      sub_event_type, primary_room, backup_room, capacity, max_group_capacity,
      can_enter_lab, requires_ppe, toa_available, maps_url, red_zone_notes,
      lab_sop_notes, survey_status, surveyed_at, updated_by
    ) values (
      p_workspace, v_faculty, v_dept, v_hmd, v_study_programs,
      v_sub_event_type, v_primary_room, v_backup_room, v_capacity, v_max_group,
      v_can_enter_lab, v_requires_ppe, v_toa_available, v_maps_url, v_red_zone,
      v_lab_sop, v_survey_status, v_surveyed_at, auth.uid()
    )
    returning id into v_saved_id;
  else
    update ops_core.venue_allocations
    set faculty_code = v_faculty,
        department_name = v_dept,
        hmd_name = v_hmd,
        study_programs = v_study_programs,
        sub_event_type = v_sub_event_type,
        primary_room = v_primary_room,
        backup_room = v_backup_room,
        capacity = v_capacity,
        max_group_capacity = v_max_group,
        can_enter_lab = v_can_enter_lab,
        requires_ppe = v_requires_ppe,
        toa_available = v_toa_available,
        maps_url = v_maps_url,
        red_zone_notes = v_red_zone,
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

-- Perbarui `public.ops_assistance_save` untuk lifecycle narasumber & kesiapan materi ODL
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
  v_contact_status text;
  v_inv_url text;
  v_ppt_mat_url text;
  v_backup_avail boolean;
  v_quiz_url text;
  v_quiz_ready boolean;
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
    v_conf_status := nullif(upper(btrim(coalesce(p_input->>'confirmation_status', ''))), '');
    v_contact_status := nullif(upper(btrim(coalesce(p_input->>'contact_status', ''))), '');
    v_inv_url := nullif(btrim(coalesce(p_input->>'invitation_letter_url', '')), '');
    v_ppt_mat_url := nullif(btrim(coalesce(p_input->>'material_ppt_url', '')), '');
    v_backup_avail := coalesce(lower(btrim(coalesce(p_input->>'backup_speaker_available', 'false'))) = 'true', false);
    v_quiz_url := nullif(btrim(coalesce(p_input->>'prepost_quiz_url', '')), '');
    v_quiz_ready := coalesce(lower(btrim(coalesce(p_input->>'quiz_ready', 'false'))) = 'true', false);
    v_notes := nullif(btrim(coalesce(p_input->>'notes', '')), '');

    -- Sinkronisasi dua arah antara contact_status (Migrasi 32) dan confirmation_status (Migrasi 29)
    if v_contact_status is null and v_conf_status is not null then
      v_contact_status := case v_conf_status
        when 'TERKONFIRMASI' then 'KONFIRMASI_HADIR'
        when 'BERHALANGAN' then 'PERLU_BACKUP'
        when 'DIHUBUNGI' then 'DIHUBUNGI'
        else 'BELUM_DIHUBUNGI'
      end;
    elsif v_contact_status is null then
      v_contact_status := 'BELUM_DIHUBUNGI';
    end if;

    if v_conf_status is null then
      v_conf_status := case v_contact_status
        when 'KONFIRMASI_HADIR' then 'TERKONFIRMASI'
        when 'PERLU_BACKUP' then 'BERHALANGAN'
        when 'DIHUBUNGI' then 'DIHUBUNGI'
        else 'BELUM_DIHUBUNGI'
      end;
    end if;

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
    if v_contact_status not in ('BELUM_DIHUBUNGI', 'DIHUBUNGI', 'KONFIRMASI_HADIR', 'PERLU_BACKUP') then
      raise exception 'Status kontak narasumber tidak valid.';
    end if;
    if v_inv_url is not null and (
      char_length(v_inv_url) > 500
      or v_inv_url !~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
    ) then
      raise exception 'Tautan surat undangan/TOR harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.';
    end if;
    if v_ppt_mat_url is not null and (
      char_length(v_ppt_mat_url) > 500
      or v_ppt_mat_url !~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
    ) then
      raise exception 'Tautan PPT materi harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.';
    end if;
    if v_quiz_url is not null and (
      char_length(v_quiz_url) > 500
      or v_quiz_url !~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com|forms\.gle|app\.wooclap\.com)/'
    ) then
      raise exception 'Tautan bank soal Pre/Post-Test harus menggunakan Google Drive/Docs/Forms, Canva, atau Wooclap HTTPS.';
    end if;
    if v_notes is not null and char_length(v_notes) > 500 then
      raise exception 'Catatan stakeholder maksimal 500 karakter.';
    end if;

    if v_id is null then
      insert into ops_core.stakeholder_directory (
        workspace_id, role_type, full_name_with_title, faculty_code,
        department_or_org, sub_event_type, confirmation_status,
        contact_status, invitation_letter_url, material_ppt_url,
        backup_speaker_available, prepost_quiz_url, quiz_ready,
        notes, updated_by
      ) values (
        p_workspace, v_role_type, v_full_name, v_faculty,
        v_dept_org, v_sub_event_type, v_conf_status,
        v_contact_status, v_inv_url, v_ppt_mat_url,
        v_backup_avail, v_quiz_url, v_quiz_ready,
        v_notes, auth.uid()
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
          contact_status = v_contact_status,
          invitation_letter_url = v_inv_url,
          material_ppt_url = v_ppt_mat_url,
          backup_speaker_available = v_backup_avail,
          prepost_quiz_url = v_quiz_url,
          quiz_ready = v_quiz_ready,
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

-- Perbarui `public.handoff_snapshot` agar Paket Estafet 2029 mencakup Red Zone, TOA, & Materi ODL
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
          'hmd_name', v.hmd_name,
          'study_programs', coalesce(to_jsonb(v.study_programs), '[]'::jsonb),
          'sub_event_type', v.sub_event_type,
          'primary_room', v.primary_room,
          'backup_room', v.backup_room,
          'capacity', v.capacity,
          'max_group_capacity', v.max_group_capacity,
          'can_enter_lab', v.can_enter_lab,
          'requires_ppe', v.requires_ppe,
          'toa_available', v.toa_available,
          'maps_url', v.maps_url,
          'red_zone_notes', v.red_zone_notes,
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
          'confirmation_status', st.confirmation_status,
          'contact_status', st.contact_status,
          'invitation_letter_url', st.invitation_letter_url,
          'material_ppt_url', st.material_ppt_url,
          'backup_speaker_available', st.backup_speaker_available,
          'prepost_quiz_url', st.prepost_quiz_url,
          'quiz_ready', st.quiz_ready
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
  public.finance_disbursement_list(uuid),
  public.finance_disbursement_save(uuid, jsonb),
  public.ops_overview(uuid),
  public.ops_venue_save(uuid, jsonb),
  public.ops_assistance_save(uuid, jsonb),
  public.handoff_snapshot(uuid)
  from public, anon, authenticated;

grant execute on function
  public.finance_disbursement_list(uuid),
  public.finance_disbursement_save(uuid, jsonb),
  public.ops_overview(uuid),
  public.ops_venue_save(uuid, jsonb),
  public.ops_assistance_save(uuid, jsonb),
  public.handoff_snapshot(uuid)
  to authenticated;
