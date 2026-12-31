-- ============================================================================
-- Migrasi 28 (Fase A): Kalkulator SLA Hari Kerja, Persuratan & SPK Panitia,
--                      serta Siklus Pengajuan Dana RAB -> Penurunan -> SPJ
--
-- Cakupan:
-- 1. Skema `requests_ops`:
--    - Fungsi deterministik `requests_ops.subtract_business_days(date, int, bool)`
--      untuk menghitung tenggat mundur H-N hari kerja sesuai matriks SOP ILITS.
--    - Perluasan `requests_ops.service_requests` untuk jenis request, kalkulasi
--      tenggat hari kerja, serta metadata Persuratan Birokrasi & SPK Panitia.
--    - Perluasan RPC `service_requests_list`, `service_request_create`, dan
--      `service_request_transition` (tetap menjaga isolasi approval per unit).
-- 2. Skema `finance`:
--    - Tabel `finance.fund_disbursement_requests` untuk siklus Pengajuan Dana
--      RAB Pesimis -> Penurunan Dana -> SPJ & verifikasi berkas Google Drive.
--    - Covering index pada seluruh kolom Foreign Key (`0 unindexed FK`).
--    - RLS aktif penuh + `revoke all` dari public/anon/authenticated.
--    - RPC `public.finance_disbursement_list` dan `public.finance_disbursement_save`
--      dengan RBAC ketat (memblokir `STAFF` dan `STAFF_AHLI` dengan `42501`).
-- ============================================================================

-- ============================================================================
-- 1. FUNGSI DETERMINISTIK HARI KERJA & PERLUASAN `requests_ops.service_requests`
-- ============================================================================

create or replace function requests_ops.subtract_business_days(
  target_date date,
  business_days integer,
  exclude_weekends boolean default true
)
returns date
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_cursor date := target_date;
  v_remaining integer := coalesce(business_days, 0);
begin
  if target_date is null or not isfinite(target_date) then
    return null;
  end if;

  if v_remaining <= 0 then
    return target_date;
  end if;

  -- Batas pengaman agar fungsi deterministik tidak pernah melampaui rentang wajar.
  v_remaining := least(v_remaining, 3650);

  if not coalesce(exclude_weekends, true) then
    return target_date - v_remaining;
  end if;

  while v_remaining > 0 loop
    v_cursor := v_cursor - 1;
    if extract(isodow from v_cursor) not in (6, 7) then
      v_remaining := v_remaining - 1;
    end if;
  end loop;

  return v_cursor;
end;
$$;

revoke all on function requests_ops.subtract_business_days(date, integer, boolean)
  from public, anon, authenticated;

alter table requests_ops.service_requests
  add column if not exists request_kind text not null default 'GENERAL',
  add column if not exists target_event_date date,
  add column if not exists lead_time_business_days integer,
  add column if not exists exclude_weekends boolean not null default true,
  add column if not exists computed_request_deadline date,
  add column if not exists letter_number text,
  add column if not exists recipient_name text,
  add column if not exists letter_stage text,
  add column if not exists draft_doc_url text,
  add column if not exists signed_doc_url text,
  add column if not exists spk_details jsonb not null default '{}'::jsonb;

alter table requests_ops.service_requests
  drop constraint if exists service_requests_request_kind_check,
  drop constraint if exists service_requests_target_event_date_check,
  drop constraint if exists service_requests_lead_time_business_days_check,
  drop constraint if exists service_requests_computed_deadline_check,
  drop constraint if exists service_requests_letter_number_check,
  drop constraint if exists service_requests_recipient_name_check,
  drop constraint if exists service_requests_letter_stage_check,
  drop constraint if exists service_requests_draft_doc_url_check,
  drop constraint if exists service_requests_signed_doc_url_check,
  drop constraint if exists service_requests_spk_details_check;

alter table requests_ops.service_requests
  add constraint service_requests_request_kind_check
    check (request_kind in ('GENERAL', 'SPK_PANITIA', 'PERSURATAN_BIROKRASI', 'BRIEF_DESAIN', 'LOGISTIK_VENUE')),
  add constraint service_requests_target_event_date_check
    check (target_event_date is null or isfinite(target_event_date)),
  add constraint service_requests_lead_time_business_days_check
    check (lead_time_business_days is null or lead_time_business_days between 0 and 120),
  add constraint service_requests_computed_deadline_check
    check (computed_request_deadline is null or isfinite(computed_request_deadline)),
  add constraint service_requests_letter_number_check
    check (letter_number is null or char_length(btrim(letter_number)) between 1 and 120),
  add constraint service_requests_recipient_name_check
    check (recipient_name is null or char_length(btrim(recipient_name)) between 1 and 160),
  add constraint service_requests_letter_stage_check
    check (letter_stage is null or letter_stage in ('DRAFT', 'SUBMITTED_BIROKRASI', 'ACC_TTD')),
  add constraint service_requests_draft_doc_url_check
    check (
      draft_doc_url is null
      or (
        char_length(draft_doc_url) <= 500
        and draft_doc_url ~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
      )
    ),
  add constraint service_requests_signed_doc_url_check
    check (
      signed_doc_url is null
      or (
        char_length(signed_doc_url) <= 500
        and signed_doc_url ~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
      )
    ),
  add constraint service_requests_spk_details_check
    check (jsonb_typeof(spk_details) = 'object' and octet_length(spk_details::text) <= 4096);

create index if not exists idx_service_requests_org_kind
  on requests_ops.service_requests (org_root_id, request_kind, updated_at desc);

alter table requests_ops.request_events
  drop constraint if exists request_events_event_type_check;

alter table requests_ops.request_events
  add constraint request_events_event_type_check
  check (
    event_type in (
      'CREATED',
      'APPROVED',
      'REJECTED',
      'STARTED',
      'REVISION_REQUESTED',
      'RESUBMITTED',
      'COMPLETED',
      'CANCELLED',
      'COMMENT',
      'NOTIFIED_WA',
      'LETTER_UPDATED'
    )
  );

-- Hapus overload lama agar tidak terjadi ambiguitas tanda tangan RPC
drop function if exists public.service_requests_list(text, text, uuid);

create or replace function public.service_requests_list(
  p_scope text default 'all',
  p_status text default null,
  p_target_workspace uuid default null,
  p_request_kind text default null
)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  v_scope text := lower(btrim(coalesce(p_scope, 'all')));
  v_status text := nullif(upper(btrim(coalesce(p_status, ''))), '');
  v_kind text := nullif(upper(btrim(coalesce(p_request_kind, ''))), '');
  v_is_exec boolean;
  v_today date := (statement_timestamp() at time zone 'Asia/Jakarta')::date;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  if v_scope not in ('all', 'mine', 'inbox') then
    raise exception 'Scope request tidak valid.';
  end if;

  if v_status is not null and v_status not in (
    'PENDING', 'APPROVED', 'IN_PROGRESS', 'REVISION_REQUESTED', 'COMPLETED', 'REJECTED', 'CANCELLED'
  ) then
    raise exception 'Filter status request tidak valid.';
  end if;

  if v_kind is not null and v_kind not in (
    'GENERAL', 'SPK_PANITIA', 'PERSURATAN_BIROKRASI', 'BRIEF_DESAIN', 'LOGISTIK_VENUE', 'PERSURATAN_SPK'
  ) then
    raise exception 'Filter jenis request tidak valid.';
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
          and r.status in ('PENDING', 'APPROVED', 'IN_PROGRESS', 'REVISION_REQUESTED')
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
      ),
      'sla_alert', (
        select count(*)::integer
        from requests_ops.service_requests r
        where r.org_root_id in (select private.user_org_roots(actor_id))
          and r.status in ('PENDING', 'APPROVED', 'IN_PROGRESS', 'REVISION_REQUESTED')
          and coalesce(r.due_date, r.computed_request_deadline) is not null
          and coalesce(r.due_date, r.computed_request_deadline) <= (v_today + 2)
          and (
            private.is_org_executive(r.org_root_id, actor_id)
            or r.requester_id = actor_id
            or private.is_target_unit_member(r.target_workspace_id, actor_id)
          )
      ),
      'persuratan_spk', (
        select count(*)::integer
        from requests_ops.service_requests r
        where r.org_root_id in (select private.user_org_roots(actor_id))
          and r.request_kind in ('SPK_PANITIA', 'PERSURATAN_BIROKRASI')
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
          r.request_kind,
          r.priority,
          r.title,
          r.description,
          r.due_date,
          r.target_event_date,
          r.lead_time_business_days,
          r.exclude_weekends,
          r.computed_request_deadline,
          r.letter_number,
          r.recipient_name,
          r.letter_stage,
          r.draft_doc_url,
          r.signed_doc_url,
          r.spk_details,
          r.brief_url,
          r.deliverable_url,
          r.sop_checklist,
          r.revision_count,
          r.max_revisions,
          r.whatsapp_target,
          case
            when r.status in ('COMPLETED', 'REJECTED', 'CANCELLED') then 'DONE'
            when coalesce(r.due_date, r.computed_request_deadline) is null then 'NONE'
            when coalesce(r.due_date, r.computed_request_deadline) < v_today then 'OVERDUE'
            when coalesce(r.due_date, r.computed_request_deadline) <= (v_today + 2) then 'DUE_SOON'
            else 'ON_TRACK'
          end as sla_state,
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
          (r.status in ('APPROVED', 'IN_PROGRESS', 'REVISION_REQUESTED') and private.can_work_target_request(r.target_workspace_id, actor_id)) as can_work,
          (
            r.status in ('IN_PROGRESS', 'COMPLETED')
            and r.revision_count < r.max_revisions
            and (r.requester_id = actor_id or private.is_org_executive(r.org_root_id, actor_id))
          ) as can_request_revision,
          (r.status = 'REVISION_REQUESTED' and private.can_work_target_request(r.target_workspace_id, actor_id)) as can_resubmit,
          (r.status = 'PENDING' and r.requester_id = actor_id) as can_cancel,
          (
            r.requester_id = actor_id
            or private.is_target_unit_member(r.target_workspace_id, actor_id)
            or private.is_org_executive(r.org_root_id, actor_id)
          ) as can_comment,
          (
            r.request_kind in ('SPK_PANITIA', 'PERSURATAN_BIROKRASI')
            and r.status not in ('REJECTED', 'CANCELLED')
            and (
              private.can_work_target_request(r.target_workspace_id, actor_id)
              or (r.requester_id = actor_id and r.status = 'PENDING')
            )
          ) as can_update_letter,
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
            v_kind is null
            or (v_kind = 'PERSURATAN_SPK' and r.request_kind in ('SPK_PANITIA', 'PERSURATAN_BIROKRASI'))
            or (v_kind <> 'PERSURATAN_SPK' and r.request_kind = v_kind)
          )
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
        limit 100
      ) as req_row
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.service_request_create(p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  v_target_ws uuid;
  v_source_ws uuid;
  v_org_root uuid;
  v_category text := upper(btrim(coalesce(p_input->>'category', 'LAINNYA')));
  v_request_kind text := upper(btrim(coalesce(p_input->>'request_kind', 'GENERAL')));
  v_priority_text text := upper(btrim(coalesce(p_input->>'priority', 'NORMAL')));
  v_priority requests_ops.request_priority;
  v_title text := btrim(coalesce(p_input->>'title', ''));
  v_desc text := btrim(coalesce(p_input->>'description', ''));
  v_due_text text := nullif(btrim(coalesce(p_input->>'due_date', '')), '');
  v_due_date date := null;
  v_target_event_raw text := nullif(btrim(coalesce(p_input->>'target_event_date', '')), '');
  v_target_event_date date := null;
  v_lead_days_raw text := nullif(btrim(coalesce(p_input->>'lead_time_business_days', '')), '');
  v_lead_days integer := null;
  v_exclude_weekends boolean := case
    when p_input ? 'exclude_weekends' then lower(btrim(coalesce(p_input->>'exclude_weekends', 'true'))) <> 'false'
    else true
  end;
  v_computed_deadline date := null;
  v_letter_number text := nullif(btrim(coalesce(p_input->>'letter_number', '')), '');
  v_recipient_name text := nullif(btrim(coalesce(p_input->>'recipient_name', '')), '');
  v_letter_stage text := nullif(upper(btrim(coalesce(p_input->>'letter_stage', ''))), '');
  v_draft_doc_url text := nullif(btrim(coalesce(p_input->>'draft_doc_url', '')), '');
  v_signed_doc_url text := nullif(btrim(coalesce(p_input->>'signed_doc_url', '')), '');
  v_spk_details jsonb := coalesce(p_input->'spk_details', '{}'::jsonb);
  v_brief_url text := nullif(btrim(coalesce(p_input->>'brief_url', '')), '');
  v_checklist jsonb := coalesce(p_input->'sop_checklist', '[]'::jsonb);
  v_max_rev_raw text := nullif(btrim(coalesce(p_input->>'max_revisions', '')), '');
  v_max_rev integer := 2;
  v_wa_target text := nullif(btrim(coalesce(p_input->>'whatsapp_target', '')), '');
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

  if v_request_kind not in ('GENERAL', 'SPK_PANITIA', 'PERSURATAN_BIROKRASI', 'BRIEF_DESAIN', 'LOGISTIK_VENUE') then
    raise exception 'Jenis request operasional tidak valid.';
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

  if v_target_event_raw is not null then
    if v_target_event_raw !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception 'Format tanggal target acara harus YYYY-MM-DD.';
    end if;
    v_target_event_date := v_target_event_raw::date;
  end if;

  if v_lead_days_raw is not null then
    if v_lead_days_raw !~ '^[0-9]{1,3}$' then
      raise exception 'Lead time hari kerja harus berupa angka bulat 0 sampai 120.';
    end if;
    v_lead_days := v_lead_days_raw::integer;
    if v_lead_days < 0 or v_lead_days > 120 then
      raise exception 'Lead time hari kerja harus antara 0 dan 120 hari.';
    end if;
  end if;

  if v_target_event_date is not null and v_lead_days is not null then
    v_computed_deadline := requests_ops.subtract_business_days(
      v_target_event_date,
      v_lead_days,
      v_exclude_weekends
    );
    if v_due_date is null then
      v_due_date := v_computed_deadline;
    end if;
  end if;

  if v_letter_number is not null and char_length(v_letter_number) > 120 then
    raise exception 'Nomor surat maksimal 120 karakter.';
  end if;

  if v_recipient_name is not null and char_length(v_recipient_name) > 160 then
    raise exception 'Nama penerima surat/SPK maksimal 160 karakter.';
  end if;

  if v_letter_stage is null and v_request_kind in ('SPK_PANITIA', 'PERSURATAN_BIROKRASI') then
    v_letter_stage := 'DRAFT';
  end if;

  if v_letter_stage is not null and v_letter_stage not in ('DRAFT', 'SUBMITTED_BIROKRASI', 'ACC_TTD') then
    raise exception 'Tahap persuratan tidak valid.';
  end if;

  if v_draft_doc_url is not null and (
    char_length(v_draft_doc_url) > 500
    or v_draft_doc_url !~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
  ) then
    raise exception 'Tautan draf surat harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.';
  end if;

  if v_signed_doc_url is not null and (
    char_length(v_signed_doc_url) > 500
    or v_signed_doc_url !~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
  ) then
    raise exception 'Tautan surat ACC/TTD harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.';
  end if;

  if jsonb_typeof(v_spk_details) <> 'object' or octet_length(v_spk_details::text) > 4096 then
    raise exception 'Format detail SPK panitia tidak valid.';
  end if;

  if v_brief_url is not null and (
    char_length(v_brief_url) > 500
    or v_brief_url !~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
  ) then
    raise exception 'Tautan brief/referensi harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.';
  end if;

  if jsonb_typeof(v_checklist) <> 'array' or jsonb_array_length(v_checklist) > 20 then
    raise exception 'Format checklist SOP tidak valid (maksimal 20 butir).';
  end if;

  if v_max_rev_raw is not null then
    if v_max_rev_raw !~ '^[1-5]$' then
      raise exception 'Batas revisi SOP harus antara 1 dan 5 putaran.';
    end if;
    v_max_rev := v_max_rev_raw::integer;
  end if;

  if v_wa_target is not null and (
    char_length(v_wa_target) not between 8 and 64
    or v_wa_target !~ '^(\+?[0-9 -]{8,20}|[0-9-]{8,30}@g\.us)$'
  ) then
    raise exception 'Target nomor atau ID grup WhatsApp tidak valid.';
  end if;

  insert into requests_ops.service_requests (
    org_root_id,
    source_workspace_id,
    target_workspace_id,
    requester_id,
    category,
    request_kind,
    priority,
    title,
    description,
    due_date,
    target_event_date,
    lead_time_business_days,
    exclude_weekends,
    computed_request_deadline,
    letter_number,
    recipient_name,
    letter_stage,
    draft_doc_url,
    signed_doc_url,
    spk_details,
    brief_url,
    sop_checklist,
    max_revisions,
    whatsapp_target
  ) values (
    v_org_root,
    v_source_ws,
    v_target_ws,
    actor_id,
    v_category,
    v_request_kind,
    v_priority,
    v_title,
    v_desc,
    v_due_date,
    v_target_event_date,
    v_lead_days,
    v_exclude_weekends,
    v_computed_deadline,
    v_letter_number,
    v_recipient_name,
    v_letter_stage,
    v_draft_doc_url,
    v_signed_doc_url,
    v_spk_details,
    v_brief_url,
    v_checklist,
    v_max_rev,
    v_wa_target
  )
  returning id into v_created_id;

  insert into requests_ops.request_events (request_id, actor_id, event_type, note)
  values (v_created_id, actor_id, 'CREATED', null);

  return v_created_id;
end;
$$;

drop function if exists public.service_request_transition(uuid, text, text, text);

create or replace function public.service_request_transition(
  p_request_id uuid,
  p_action text,
  p_note text default null,
  p_deliverable_url text default null,
  p_meta jsonb default null
)
returns text
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  v_action text := upper(btrim(coalesce(p_action, '')));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_deliverable text := nullif(btrim(coalesce(p_deliverable_url, '')), '');
  v_meta jsonb := case when p_meta is not null and jsonb_typeof(p_meta) = 'object' then p_meta else null end;
  v_letter_number text := null;
  v_recipient_name text := null;
  v_letter_stage text := null;
  v_draft_doc_url text := null;
  v_signed_doc_url text := null;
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

  if v_action not in (
    'APPROVE', 'REJECT', 'START', 'REQUEST_REVISION', 'RESUBMIT', 'COMPLETE', 'CANCEL', 'COMMENT', 'UPDATE_LETTER'
  ) then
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

  if v_meta is not null then
    if v_meta ? 'letter_number' then
      v_letter_number := nullif(btrim(coalesce(v_meta->>'letter_number', '')), '');
      if v_letter_number is not null and char_length(v_letter_number) > 120 then
        raise exception 'Nomor surat maksimal 120 karakter.';
      end if;
    end if;
    if v_meta ? 'recipient_name' then
      v_recipient_name := nullif(btrim(coalesce(v_meta->>'recipient_name', '')), '');
      if v_recipient_name is not null and char_length(v_recipient_name) > 160 then
        raise exception 'Nama penerima surat/SPK maksimal 160 karakter.';
      end if;
    end if;
    if v_meta ? 'letter_stage' then
      v_letter_stage := nullif(upper(btrim(coalesce(v_meta->>'letter_stage', ''))), '');
      if v_letter_stage is not null and v_letter_stage not in ('DRAFT', 'SUBMITTED_BIROKRASI', 'ACC_TTD') then
        raise exception 'Tahap persuratan tidak valid.';
      end if;
    end if;
    if v_meta ? 'draft_doc_url' then
      v_draft_doc_url := nullif(btrim(coalesce(v_meta->>'draft_doc_url', '')), '');
      if v_draft_doc_url is not null and (
        char_length(v_draft_doc_url) > 500
        or v_draft_doc_url !~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
      ) then
        raise exception 'Tautan draf surat harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.';
      end if;
    end if;
    if v_meta ? 'signed_doc_url' then
      v_signed_doc_url := nullif(btrim(coalesce(v_meta->>'signed_doc_url', '')), '');
      if v_signed_doc_url is not null and (
        char_length(v_signed_doc_url) > 500
        or v_signed_doc_url !~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
      ) then
        raise exception 'Tautan surat ACC/TTD harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.';
      end if;
    end if;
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

  elsif v_action = 'REQUEST_REVISION' then
    if not (req.requester_id = actor_id or private.is_org_executive(req.org_root_id, actor_id)) then
      raise exception 'Hanya pemohon asli atau PO/BPH yang dapat mengajukan permintaan revisi.' using errcode = '42501';
    end if;
    if req.status not in ('IN_PROGRESS', 'COMPLETED') then
      raise exception 'Revisi hanya dapat diminta saat pekerjaan berjalan atau setelah diserahkan.';
    end if;
    if req.revision_count >= req.max_revisions then
      raise exception 'Batas maksimal putaran revisi SOP (%x) sudah tercapai.', req.max_revisions;
    end if;
    if v_note is null then
      raise exception 'Detail poin revisi wajib diisi agar tim tujuan tidak bingung.';
    end if;
    v_next_status := 'REVISION_REQUESTED';
    v_event_type := 'REVISION_REQUESTED';

    update requests_ops.service_requests
    set status = v_next_status,
        revision_count = req.revision_count + 1,
        updated_at = statement_timestamp()
    where id = req.id;

  elsif v_action = 'RESUBMIT' then
    if not private.can_work_target_request(req.target_workspace_id, actor_id) then
      raise exception 'Hanya anggota divisi tujuan (Staff Ahli ke atas) yang dapat menyerahkan hasil revisi.' using errcode = '42501';
    end if;
    if req.status <> 'REVISION_REQUESTED' then
      raise exception 'Request tidak sedang dalam status Perlu Revisi.';
    end if;
    v_next_status := 'IN_PROGRESS';
    v_event_type := 'RESUBMITTED';

    update requests_ops.service_requests
    set status = v_next_status,
        deliverable_url = coalesce(v_deliverable, deliverable_url),
        updated_at = statement_timestamp()
    where id = req.id;

  elsif v_action = 'COMPLETE' then
    if not private.can_work_target_request(req.target_workspace_id, actor_id) then
      raise exception 'Hanya anggota divisi tujuan (Staff Ahli ke atas) yang dapat menyelesaikan request ini.' using errcode = '42501';
    end if;
    if req.status not in ('APPROVED', 'IN_PROGRESS', 'REVISION_REQUESTED') then
      raise exception 'Hanya request yang sudah disetujui, dikerjakan, atau direvisi yang dapat diselesaikan.';
    end if;
    v_next_status := 'COMPLETED';
    v_event_type := 'COMPLETED';

    update requests_ops.service_requests
    set status = v_next_status,
        deliverable_url = coalesce(v_deliverable, deliverable_url),
        letter_number = case when v_meta is not null and v_meta ? 'letter_number' then v_letter_number else letter_number end,
        letter_stage = case when v_meta is not null and v_meta ? 'letter_stage' then v_letter_stage else letter_stage end,
        draft_doc_url = case when v_meta is not null and v_meta ? 'draft_doc_url' then v_draft_doc_url else draft_doc_url end,
        signed_doc_url = case when v_meta is not null and v_meta ? 'signed_doc_url' then v_signed_doc_url else signed_doc_url end,
        updated_at = statement_timestamp()
    where id = req.id;

  elsif v_action = 'UPDATE_LETTER' then
    if req.request_kind not in ('SPK_PANITIA', 'PERSURATAN_BIROKRASI') then
      raise exception 'Pembaruan metadata persuratan hanya berlaku untuk request Persuratan atau SPK Panitia.';
    end if;
    if req.status in ('REJECTED', 'CANCELLED') then
      raise exception 'Metadata surat tidak dapat diubah pada request yang sudah ditolak atau dibatalkan.';
    end if;
    if not (
      private.can_work_target_request(req.target_workspace_id, actor_id)
      or (req.requester_id = actor_id and req.status = 'PENDING')
    ) then
      raise exception 'Hanya divisi tujuan (Staff Ahli ke atas) atau pemohon saat masih Menunggu yang dapat memperbarui berkas persuratan.' using errcode = '42501';
    end if;
    if v_meta is null then
      raise exception 'Isi pembaruan metadata surat wajib disertakan.';
    end if;
    v_next_status := req.status;
    v_event_type := 'LETTER_UPDATED';

    update requests_ops.service_requests
    set letter_number = case when v_meta ? 'letter_number' then v_letter_number else letter_number end,
        recipient_name = case when v_meta ? 'recipient_name' then v_recipient_name else recipient_name end,
        letter_stage = case when v_meta ? 'letter_stage' then coalesce(v_letter_stage, letter_stage) else letter_stage end,
        draft_doc_url = case when v_meta ? 'draft_doc_url' then v_draft_doc_url else draft_doc_url end,
        signed_doc_url = case when v_meta ? 'signed_doc_url' then v_signed_doc_url else signed_doc_url end,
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

revoke all on function
  public.service_requests_list(text, text, uuid, text),
  public.service_request_create(jsonb),
  public.service_request_transition(uuid, text, text, text, jsonb)
  from public, anon, authenticated;

grant execute on function
  public.service_requests_list(text, text, uuid, text),
  public.service_request_create(jsonb),
  public.service_request_transition(uuid, text, text, text, jsonb)
  to authenticated;

-- ============================================================================
-- 2. SIKLUS PENGAJUAN DANA RAB -> PENURUNAN DANA -> SPJ (`finance`)
-- ============================================================================

create table if not exists finance.fund_disbursement_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  budget_id uuid references finance.budgets(id) on delete set null,
  requested_by uuid not null references public.profiles(id) on delete restrict,
  verified_by uuid references public.profiles(id) on delete set null,
  sub_event_label text not null check (char_length(btrim(sub_event_label)) between 1 and 120),
  item_name text not null check (char_length(btrim(item_name)) between 2 and 160),
  purchase_category text not null check (
    purchase_category in (
      'PKP_OFFLINE_UNDER_10M',
      'PKP_OFFLINE_OVER_10M',
      'NON_PKP',
      'VENDOR',
      'INTERNAL_OPERATIONAL'
    )
  ),
  disbursement_method text not null check (
    disbursement_method in ('PENGAJUAN_DANA', 'REIMBURSE', 'DP_PELUNASAN')
  ),
  planned_rab_amount numeric(14, 2) not null default 0 check (
    planned_rab_amount >= 0 and scale(planned_rab_amount) <= 2
  ),
  requested_amount numeric(14, 2) not null check (
    requested_amount > 0 and scale(requested_amount) <= 2
  ),
  realized_amount numeric(14, 2) not null default 0 check (
    realized_amount >= 0 and scale(realized_amount) <= 2
  ),
  needed_on_date date check (needed_on_date is null or isfinite(needed_on_date)),
  spj_due_date date check (spj_due_date is null or isfinite(spj_due_date)),
  mou_drive_url text check (
    mou_drive_url is null
    or (
      char_length(mou_drive_url) <= 500
      and mou_drive_url ~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
    )
  ),
  spj_folder_drive_url text check (
    spj_folder_drive_url is null
    or (
      char_length(spj_folder_drive_url) <= 500
      and spj_folder_drive_url ~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/'
    )
  ),
  documents_verified boolean not null default false,
  status text not null default 'DRAFT' check (
    status in ('DRAFT', 'SUBMITTED', 'VERIFIED', 'DISBURSED', 'SPJ_SUBMITTED', 'SETTLED', 'REJECTED')
  ),
  submission_code text not null check (char_length(btrim(submission_code)) between 3 and 48),
  notes text check (notes is null or char_length(btrim(notes)) <= 1000),
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp()
);

-- Covering index penuh untuk seluruh kolom Foreign Key (`0 unindexed FK`)
create index if not exists idx_fund_disbursement_workspace_id
  on finance.fund_disbursement_requests (workspace_id, updated_at desc, id desc);
create index if not exists idx_fund_disbursement_budget_id
  on finance.fund_disbursement_requests (budget_id);
create index if not exists idx_fund_disbursement_requested_by
  on finance.fund_disbursement_requests (requested_by);
create index if not exists idx_fund_disbursement_verified_by
  on finance.fund_disbursement_requests (verified_by);
create unique index if not exists idx_fund_disbursement_workspace_code
  on finance.fund_disbursement_requests (workspace_id, lower(submission_code));

alter table finance.fund_disbursement_requests enable row level security;
revoke all on table finance.fund_disbursement_requests from public, anon, authenticated;

-- RPC Daftar Pengajuan Dana & Ringkasan Komparasi RAB Pesimis vs Realisasi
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

-- RPC Simpan / Perbarui / Hapus Pengajuan Dana & SPJ (RBAC ketat: blokir STAFF & STAFF_AHLI)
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

revoke all on function
  public.finance_disbursement_list(uuid),
  public.finance_disbursement_save(uuid, jsonb)
  from public, anon, authenticated;

grant execute on function
  public.finance_disbursement_list(uuid),
  public.finance_disbursement_save(uuid, jsonb)
  to authenticated;
