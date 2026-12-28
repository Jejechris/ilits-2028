-- ============================================================================
-- Migrasi 26: Gelombang Inovasi Operasional ILITS 2028
--             1. Template SOP & Checklist Request, Batas Revisi (max 2x),
--                SLA H-2 / Lewat SLA, & Konteks Notifikasi WA Fonnte 1-arah
--             2. Absensi Rapat Kode 6-Digit / QR & Notulensi Terhubung (`meetings_ops`)
--             3. Kode Wilayah Provinsi Indonesia pada Forda (`ops_core.forda_regions`)
--             4. Radar Beban Kerja & Command Timeline Lintas Divisi
--             5. Laporan Kinerja Data Riil & Upgrade Paket Estafet 2029
--                (Arus kas tetap terkunci ketat untuk Kasubdiv/Wakasubdiv ke atas)
-- ============================================================================

-- ============================================================================
-- 1. REQUEST LINTAS DIVISI: SOP CHECKLIST, REVISI, SLA, & KONTEKS WA FONNTE
-- ============================================================================

alter table requests_ops.service_requests
  add column if not exists sop_checklist jsonb not null default '[]'::jsonb,
  add column if not exists revision_count integer not null default 0,
  add column if not exists max_revisions integer not null default 2,
  add column if not exists whatsapp_target text;

alter table requests_ops.service_requests
  drop constraint if exists service_requests_revision_count_check,
  drop constraint if exists service_requests_max_revisions_check,
  drop constraint if exists service_requests_sop_checklist_check,
  drop constraint if exists service_requests_whatsapp_target_check;

alter table requests_ops.service_requests
  add constraint service_requests_revision_count_check
    check (revision_count >= 0 and revision_count <= 10),
  add constraint service_requests_max_revisions_check
    check (max_revisions between 1 and 5),
  add constraint service_requests_sop_checklist_check
    check (jsonb_typeof(sop_checklist) = 'array' and jsonb_array_length(sop_checklist) <= 20),
  add constraint service_requests_whatsapp_target_check
    check (whatsapp_target is null or char_length(btrim(whatsapp_target)) between 8 and 64);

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
      'NOTIFIED_WA'
    )
  );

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
          and r.due_date is not null
          and r.due_date <= (v_today + 2)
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
          r.sop_checklist,
          r.revision_count,
          r.max_revisions,
          r.whatsapp_target,
          case
            when r.status in ('COMPLETED', 'REJECTED', 'CANCELLED') then 'DONE'
            when r.due_date is null then 'NONE'
            when r.due_date < v_today then 'OVERDUE'
            when r.due_date <= (v_today + 2) then 'DUE_SOON'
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
    priority,
    title,
    description,
    due_date,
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
    v_priority,
    v_title,
    v_desc,
    v_due_date,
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

  if v_action not in ('APPROVE', 'REJECT', 'START', 'REQUEST_REVISION', 'RESUBMIT', 'COMPLETE', 'CANCEL', 'COMMENT') then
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

create or replace function public.service_request_notify_context(p_request_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  rec record;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  select
    r.id,
    r.title,
    r.category,
    r.priority,
    r.status,
    r.due_date,
    r.deliverable_url,
    r.whatsapp_target,
    r.revision_count,
    r.max_revisions,
    src.name as source_name,
    tgt.name as target_name,
    private.display_label(req_prof.full_name, req_user.email) as requester_name
  into rec
  from requests_ops.service_requests r
  join public.workspaces tgt on tgt.id = r.target_workspace_id
  left join public.workspaces src on src.id = r.source_workspace_id
  join auth.users req_user on req_user.id = r.requester_id
  left join public.profiles req_prof on req_prof.id = r.requester_id
  where r.id = p_request_id
    and r.org_root_id in (select private.user_org_roots(actor_id))
    and (
      r.requester_id = actor_id
      or private.is_target_unit_member(r.target_workspace_id, actor_id)
      or private.is_org_executive(r.org_root_id, actor_id)
    );

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'id', rec.id,
    'title', rec.title,
    'category', rec.category,
    'priority', rec.priority,
    'status', rec.status,
    'due_date', rec.due_date,
    'deliverable_url', rec.deliverable_url,
    'whatsapp_target', rec.whatsapp_target,
    'revision_count', rec.revision_count,
    'max_revisions', rec.max_revisions,
    'source_name', rec.source_name,
    'target_name', rec.target_name,
    'requester_name', rec.requester_name
  );
end;
$$;

create or replace function public.service_request_record_wa(
  p_request_id uuid,
  p_status text,
  p_detail text
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  v_status text := upper(btrim(coalesce(p_status, 'SKIPPED')));
  v_detail text := left(btrim(coalesce(p_detail, '')), 500);
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from requests_ops.service_requests r
    where r.id = p_request_id
      and r.org_root_id in (select private.user_org_roots(actor_id))
      and (
        r.requester_id = actor_id
        or private.is_target_unit_member(r.target_workspace_id, actor_id)
        or private.is_org_executive(r.org_root_id, actor_id)
      )
  ) then
    raise exception 'Request tidak ditemukan.' using errcode = '42501';
  end if;

  insert into requests_ops.request_events (request_id, actor_id, event_type, note)
  values (p_request_id, actor_id, 'NOTIFIED_WA', left('WA Fonnte (' || v_status || '): ' || v_detail, 1000));
end;
$$;

-- ============================================================================
-- 2. ABSENSI RAPAT KODE 6-DIGIT / QR & NOTULENSI TERHUBUNG (`meetings_ops`)
-- ============================================================================

create schema if not exists meetings_ops;
revoke all on schema meetings_ops from public, anon, authenticated;

create table if not exists meetings_ops.meetings (
  id uuid primary key default gen_random_uuid(),
  org_root_id uuid not null references public.workspaces(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 3 and 140),
  agenda text check (agenda is null or char_length(btrim(agenda)) <= 1000),
  location text check (location is null or char_length(btrim(location)) <= 160),
  starts_at timestamptz not null,
  checkin_code text not null check (checkin_code ~ '^[A-Z0-9]{6}$'),
  checkin_open boolean not null default true,
  minutes_md text not null default '' check (char_length(minutes_md) <= 8000),
  action_items jsonb not null default '[]'::jsonb check (
    jsonb_typeof(action_items) = 'array' and jsonb_array_length(action_items) <= 40
  ),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp()
);

create index if not exists idx_meetings_org_root_id
  on meetings_ops.meetings (org_root_id, starts_at desc, id desc);
create index if not exists idx_meetings_workspace_id
  on meetings_ops.meetings (workspace_id);
create index if not exists idx_meetings_created_by
  on meetings_ops.meetings (created_by);
create unique index if not exists idx_meetings_org_code_unique
  on meetings_ops.meetings (org_root_id, checkin_code);

create table if not exists meetings_ops.attendances (
  meeting_id uuid not null references meetings_ops.meetings(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete restrict,
  unit_workspace_id uuid references public.workspaces(id) on delete set null,
  note text check (note is null or char_length(btrim(note)) <= 200),
  checked_in_at timestamptz not null default statement_timestamp(),
  primary key (meeting_id, user_id)
);

create index if not exists idx_meeting_attendances_user_id
  on meetings_ops.attendances (user_id);
create index if not exists idx_meeting_attendances_unit_workspace_id
  on meetings_ops.attendances (unit_workspace_id);

alter table meetings_ops.meetings enable row level security;
alter table meetings_ops.attendances enable row level security;

create or replace function private.generate_checkin_code()
returns text
language plpgsql
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  out_code text := '';
  i integer;
  idx integer;
begin
  for i in 1..6 loop
    idx := 1 + floor(random() * length(alphabet))::integer;
    out_code := out_code || substr(alphabet, idx, 1);
  end loop;
  return out_code;
end;
$$;

create or replace function public.meetings_list(p_limit integer default 40)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  safe_limit integer := least(greatest(coalesce(p_limit, 40), 1), 80);
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'manageable_workspaces', coalesce((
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
    'meetings', coalesce((
      select jsonb_agg(m_row order by m_row.starts_at desc, m_row.id desc)
      from (
        select
          m.id,
          m.org_root_id,
          m.workspace_id,
          ws.name as workspace_name,
          ws.unit_type,
          m.title,
          m.agenda,
          m.location,
          m.starts_at,
          m.checkin_open,
          case
            when exists (
              select 1 from private.effective_membership(m.workspace_id, actor_id) em
              where private.has_full_event_scope(em.position)
            ) then m.checkin_code
            else null
          end as checkin_code,
          exists (
            select 1 from private.effective_membership(m.workspace_id, actor_id) em
            where private.has_full_event_scope(em.position)
          ) as can_manage,
          m.minutes_md,
          m.action_items,
          private.display_label(cr_prof.full_name, cr_user.email) as created_by_name,
          m.created_at,
          m.updated_at,
          (select count(*)::integer from meetings_ops.attendances a where a.meeting_id = m.id) as attendance_count,
          exists (
            select 1 from meetings_ops.attendances a
            where a.meeting_id = m.id and a.user_id = actor_id
          ) as checked_in_by_me,
          coalesce((
            select jsonb_agg(jsonb_build_object(
              'user_id', a.user_id,
              'name', private.display_label(ap.full_name, au.email),
              'username', split_part(lower(au.email), '@', 1),
              'unit_name', uw.name,
              'note', a.note,
              'checked_in_at', a.checked_in_at
            ) order by a.checked_in_at asc, a.user_id asc)
            from meetings_ops.attendances a
            join auth.users au on au.id = a.user_id
            left join public.profiles ap on ap.id = a.user_id
            left join public.workspaces uw on uw.id = a.unit_workspace_id
            where a.meeting_id = m.id
          ), '[]'::jsonb) as attendees
        from meetings_ops.meetings m
        join public.workspaces ws on ws.id = m.workspace_id
        join auth.users cr_user on cr_user.id = m.created_by
        left join public.profiles cr_prof on cr_prof.id = m.created_by
        where m.org_root_id in (select private.user_org_roots(actor_id))
          and (
            ws.unit_type = 'EXECUTIVE'
            or exists (
              select 1 from private.accessible_workspaces_for(actor_id) aw
              where aw.workspace_id = m.workspace_id
            )
            or exists (
              select 1 from meetings_ops.attendances a
              where a.meeting_id = m.id and a.user_id = actor_id
            )
          )
        order by m.starts_at desc, m.id desc
        limit safe_limit
      ) as m_row
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.meeting_create(p_input jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  v_workspace_id uuid;
  v_org_root uuid;
  v_pos public.organization_position;
  v_title text := btrim(coalesce(p_input->>'title', ''));
  v_agenda text := nullif(btrim(coalesce(p_input->>'agenda', '')), '');
  v_location text := nullif(btrim(coalesce(p_input->>'location', '')), '');
  v_starts_raw text := btrim(coalesce(p_input->>'starts_at', ''));
  v_starts_at timestamptz;
  v_code text;
  v_attempt integer := 0;
  v_meeting_id uuid;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  if p_input is null or jsonb_typeof(p_input) <> 'object' then
    raise exception 'Format pembuatan rapat tidak valid.';
  end if;

  begin
    v_workspace_id := nullif(btrim(coalesce(p_input->>'workspace_id', '')), '')::uuid;
  exception when invalid_text_representation then
    raise exception 'Workspace rapat tidak valid.';
  end;

  select em.position into v_pos
  from private.effective_membership(v_workspace_id, actor_id) em
  where em.workspace_kind = 'ORGANISASI';

  if not found or not private.has_full_event_scope(v_pos) then
    raise exception 'Hanya jabatan Staff Ahli ke atas di unit terkait yang dapat membuat sesi rapat.' using errcode = '42501';
  end if;

  v_org_root := private.org_root_for(v_workspace_id);
  if v_org_root is null then
    raise exception 'Workspace organisasi tidak valid.';
  end if;

  if char_length(v_title) not between 3 and 140 then
    raise exception 'Judul rapat harus antara 3 dan 140 karakter.';
  end if;
  if v_agenda is not null and char_length(v_agenda) > 1000 then
    raise exception 'Agenda rapat maksimal 1000 karakter.';
  end if;
  if v_location is not null and char_length(v_location) > 160 then
    raise exception 'Lokasi atau tautan rapat maksimal 160 karakter.';
  end if;

  if v_starts_raw = '' then
    v_starts_at := statement_timestamp();
  else
    begin
      if v_starts_raw ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$' then
        v_starts_at := (v_starts_raw::timestamp at time zone 'Asia/Jakarta');
      else
        v_starts_at := v_starts_raw::timestamptz;
      end if;
    exception when others then
      raise exception 'Format waktu mulai rapat tidak valid.';
    end;
  end if;

  loop
    v_attempt := v_attempt + 1;
    v_code := private.generate_checkin_code();
    exit when not exists (
      select 1 from meetings_ops.meetings m
      where m.org_root_id = v_org_root and m.checkin_code = v_code
    );
    if v_attempt >= 12 then
      raise exception 'Gagal membuat kode presensi unik. Coba lagi.';
    end if;
  end loop;

  insert into meetings_ops.meetings (
    org_root_id,
    workspace_id,
    title,
    agenda,
    location,
    starts_at,
    checkin_code,
    created_by
  ) values (
    v_org_root,
    v_workspace_id,
    v_title,
    v_agenda,
    v_location,
    v_starts_at,
    v_code,
    actor_id
  )
  returning id into v_meeting_id;

  -- Otomatis catat kehadiran pembuat rapat
  insert into meetings_ops.attendances (meeting_id, user_id, unit_workspace_id, note)
  values (v_meeting_id, actor_id, v_workspace_id, 'Penyelenggara rapat')
  on conflict (meeting_id, user_id) do nothing;

  return jsonb_build_object(
    'id', v_meeting_id,
    'checkin_code', v_code
  );
end;
$$;

create or replace function public.meeting_checkin(p_code text, p_note text default null)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_meeting meetings_ops.meetings;
  v_unit_ws uuid;
  v_saved meetings_ops.attendances;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  if char_length(v_code) <> 6 then
    raise exception 'Masukkan kode presensi rapat 6 karakter yang valid.';
  end if;

  if v_note is not null and char_length(v_note) > 200 then
    raise exception 'Catatan kehadiran maksimal 200 karakter.';
  end if;

  select * into v_meeting
  from meetings_ops.meetings m
  where m.checkin_code = v_code
    and m.org_root_id in (select private.user_org_roots(actor_id))
  limit 1;

  if not found then
    raise exception 'Kode presensi rapat tidak ditemukan di organisasi Anda.';
  end if;

  if not v_meeting.checkin_open then
    raise exception 'Sesi presensi untuk rapat ini sudah ditutup.';
  end if;

  select m.workspace_id into v_unit_ws
  from public.workspace_members m
  where m.user_id = actor_id
    and m.workspace_kind = 'ORGANISASI'
    and private.org_root_for(m.workspace_id) = v_meeting.org_root_id
  order by private.position_rank(m.position) asc, m.workspace_id asc
  limit 1;

  insert into meetings_ops.attendances (meeting_id, user_id, unit_workspace_id, note, checked_in_at)
  values (v_meeting.id, actor_id, v_unit_ws, v_note, statement_timestamp())
  on conflict (meeting_id, user_id)
  do update set
    note = coalesce(excluded.note, meetings_ops.attendances.note),
    checked_in_at = statement_timestamp()
  returning * into v_saved;

  return jsonb_build_object(
    'meeting_id', v_meeting.id,
    'title', v_meeting.title,
    'checked_in_at', v_saved.checked_in_at
  );
end;
$$;

create or replace function public.meeting_update(p_meeting_id uuid, p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  v_meeting meetings_ops.meetings;
  v_pos public.organization_position;
  v_minutes text;
  v_actions jsonb;
  v_open boolean;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  if p_meeting_id is null or p_input is null or jsonb_typeof(p_input) <> 'object' then
    raise exception 'Format pembaruan rapat tidak valid.';
  end if;

  select * into v_meeting from meetings_ops.meetings where id = p_meeting_id;
  if not found then
    raise exception 'Rapat tidak ditemukan.';
  end if;

  select em.position into v_pos
  from private.effective_membership(v_meeting.workspace_id, actor_id) em
  where em.workspace_kind = 'ORGANISASI';

  if not found or not private.has_full_event_scope(v_pos) then
    raise exception 'Hanya pengelola rapat (Staff Ahli ke atas) yang dapat memperbarui notulensi atau status presensi.' using errcode = '42501';
  end if;

  v_open := case
    when p_input ? 'checkin_open' then coalesce((p_input->>'checkin_open')::boolean, v_meeting.checkin_open)
    else v_meeting.checkin_open
  end;

  v_minutes := case
    when p_input ? 'minutes_md' then coalesce(p_input->>'minutes_md', '')
    else v_meeting.minutes_md
  end;
  if char_length(v_minutes) > 8000 then
    raise exception 'Notulensi rapat maksimal 8000 karakter.';
  end if;

  v_actions := case
    when p_input ? 'action_items' then coalesce(p_input->'action_items', '[]'::jsonb)
    else v_meeting.action_items
  end;
  if jsonb_typeof(v_actions) <> 'array' or jsonb_array_length(v_actions) > 40 then
    raise exception 'Daftar tindak lanjut maksimal 40 item.';
  end if;

  update meetings_ops.meetings
  set checkin_open = v_open,
      minutes_md = v_minutes,
      action_items = v_actions,
      updated_at = statement_timestamp()
  where id = p_meeting_id;

  return p_meeting_id;
end;
$$;

-- ============================================================================
-- 3. KODE WILAYAH PROVINSI INDONESIA PADA FORDA (`ops_core.forda_regions`)
-- ============================================================================

alter table ops_core.forda_regions
  add column if not exists province_code text;

alter table ops_core.forda_regions
  drop constraint if exists forda_regions_province_code_check;

alter table ops_core.forda_regions
  add constraint forda_regions_province_code_check
  check (province_code is null or province_code ~ '^[A-Z0-9_-]{2,20}$');

create or replace function public.ops_overview(p_workspace uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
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

create or replace function public.ops_save(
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
  can_link_finance boolean;
  action text := coalesce(nullif(p_input->>'action', ''), 'SAVE');
  target uuid := nullif(btrim(coalesce(p_input->>'id', '')), '')::uuid;
  saved_id uuid;

  f_region text;
  f_province text;
  f_coord text;
  f_permit text;
  f_subsidy text;
  f_target_raw text;
  f_confirmed_raw text;
  f_target integer;
  f_confirmed integer;
  f_drive text;
  f_note text;

  p_sub_event uuid;
  p_unit text;
  p_title text;
  p_pic text;
  p_stage text;
  p_date_raw text;
  p_doc text;
  p_note text;

  s_name text;
  s_tier text;
  s_obligation text;
  s_pic text;
  s_due_raw text;
  s_status text;
  s_proof text;
  s_note text;
  s_tx_id uuid;
begin
  select * into actor_row from ops_core.require_member(p_workspace);
  can_link_finance := private.can_access_finance(actor_row.actor_position);

  if p_entity not in ('FORDA', 'PERMIT', 'SPONSOR') then
    raise exception 'Jenis data koordinasi tidak valid.';
  end if;

  if action = 'DELETE' then
    if not private.is_org_admin_position(actor_row.actor_position) then
      raise exception 'Hanya PO, BPH, Kadiv, atau Wakadiv yang dapat menghapus catatan koordinasi.' using errcode = '42501';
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

  if not private.has_full_event_scope(actor_row.actor_position) then
    raise exception 'Hanya jabatan Staff Ahli ke atas yang dapat mengubah data koordinasi.' using errcode = '42501';
  end if;

  if p_entity = 'FORDA' then
    f_region := btrim(coalesce(p_input->>'region_name', ''));
    f_province := nullif(upper(btrim(coalesce(p_input->>'province_code', ''))), '');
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
    if f_province is not null and f_province !~ '^[A-Z0-9_-]{2,20}$' then
      raise exception 'Kode wilayah provinsi tidak valid.';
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
        workspace_id, region_name, province_code, coordinator, school_permit_status,
        target_participants, confirmed_participants, subsidy_status,
        drive_url, note, updated_by, updated_at
      )
      values (
        p_workspace, f_region, f_province, f_coord, f_permit::ops_core.forda_permit_status,
        f_target, f_confirmed, f_subsidy::ops_core.subsidy_status,
        f_drive, f_note, auth.uid(), statement_timestamp()
      )
      returning id into saved_id;
    else
      update ops_core.forda_regions
      set region_name = f_region,
          province_code = f_province,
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
    s_tx_id := nullif(btrim(coalesce(p_input->>'transaction_id', '')), '')::uuid;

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
    if s_tx_id is not null and not can_link_finance then
      raise exception 'Hanya Kasubdiv/Wakasubdiv ke atas yang dapat menautkan transaksi kas sponsor.' using errcode = '42501';
    end if;
    if s_tx_id is not null and not exists (
      select 1
      from finance.transactions t
      where t.id = s_tx_id
        and t.workspace_id = p_workspace
        and t.kind = 'INCOME'
        and t.status in ('PENDING', 'APPROVED')
    ) then
      raise exception 'Transaksi pemasukan kas tidak ditemukan atau bukan pemasukan aktif di workspace ini.';
    end if;

    if target is null then
      insert into ops_core.sponsor_deliverables (
        workspace_id, sponsor_name, tier_label, obligation, pic_name,
        due_date, status, proof_url, note, transaction_id, updated_by, updated_at
      )
      values (
        p_workspace, s_name, s_tier, s_obligation, s_pic,
        s_due_raw::date, s_status::ops_core.deliverable_status,
        s_proof, s_note, case when can_link_finance then s_tx_id else null end, auth.uid(), statement_timestamp()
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
          transaction_id = case when can_link_finance then s_tx_id else transaction_id end,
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
-- 4. RADAR BEBAN KERJA & COMMAND TIMELINE LINTAS DIVISI
-- ============================================================================

create or replace function public.org_command_timeline()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  v_today date := (statement_timestamp() at time zone 'Asia/Jakarta')::date;
  v_is_exec boolean;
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

  return jsonb_build_object(
    'generated_at', statement_timestamp(),
    'today', v_today,
    'is_executive', v_is_exec,
    'units_workload', coalesce((
      select jsonb_agg(u_row order by u_row.load_score desc, lower(u_row.name) asc)
      from (
        select
          aw.workspace_id as id,
          aw.name,
          aw.unit_type,
          aw.parent_name,
          coalesce(req_stat.pending_count, 0)::integer as pending_requests,
          coalesce(req_stat.in_progress_count, 0)::integer as in_progress_requests,
          coalesce(req_stat.revision_count, 0)::integer as revision_requests,
          coalesce(req_stat.overdue_count, 0)::integer as overdue_requests,
          coalesce(perm_stat.pending_permits, 0)::integer as pending_permits,
          coalesce(spon_stat.pending_sponsors, 0)::integer as pending_sponsors,
          (
            coalesce(req_stat.pending_count, 0) * 2
            + coalesce(req_stat.in_progress_count, 0) * 2
            + coalesce(req_stat.revision_count, 0) * 3
            + coalesce(req_stat.overdue_count, 0) * 4
            + coalesce(perm_stat.pending_permits, 0)
            + coalesce(spon_stat.pending_sponsors, 0)
          )::integer as load_score,
          case
            when coalesce(req_stat.overdue_count, 0) >= 2
              or (
                coalesce(req_stat.pending_count, 0) * 2
                + coalesce(req_stat.in_progress_count, 0) * 2
                + coalesce(req_stat.revision_count, 0) * 3
                + coalesce(req_stat.overdue_count, 0) * 4
                + coalesce(perm_stat.pending_permits, 0)
                + coalesce(spon_stat.pending_sponsors, 0)
              ) >= 14 then 'OVERLOAD'
            when (
                coalesce(req_stat.pending_count, 0) * 2
                + coalesce(req_stat.in_progress_count, 0) * 2
                + coalesce(req_stat.revision_count, 0) * 3
                + coalesce(req_stat.overdue_count, 0) * 4
                + coalesce(perm_stat.pending_permits, 0)
                + coalesce(spon_stat.pending_sponsors, 0)
              ) >= 7 then 'PADAT'
            when (
                coalesce(req_stat.pending_count, 0)
                + coalesce(req_stat.in_progress_count, 0)
                + coalesce(req_stat.revision_count, 0)
                + coalesce(perm_stat.pending_permits, 0)
                + coalesce(spon_stat.pending_sponsors, 0)
              ) >= 1 then 'SEDANG'
            else 'RINGAN'
          end as load_level
        from private.accessible_workspaces_for(actor_id) aw
        left join lateral (
          select
            count(*) filter (where r.status = 'PENDING') as pending_count,
            count(*) filter (where r.status in ('APPROVED', 'IN_PROGRESS')) as in_progress_count,
            count(*) filter (where r.status = 'REVISION_REQUESTED') as revision_count,
            count(*) filter (where r.status in ('PENDING', 'APPROVED', 'IN_PROGRESS', 'REVISION_REQUESTED') and r.due_date is not null and r.due_date < v_today) as overdue_count
          from requests_ops.service_requests r
          where r.target_workspace_id = aw.workspace_id
        ) req_stat on true
        left join lateral (
          select count(*) as pending_permits
          from ops_core.permits p
          where p.workspace_id = aw.workspace_id and p.stage <> 'TERBIT'
        ) perm_stat on true
        left join lateral (
          select count(*) as pending_sponsors
          from ops_core.sponsor_deliverables s
          where s.workspace_id = aw.workspace_id and s.status <> 'SELESAI'
        ) spon_stat on true
        where aw.kind = 'ORGANISASI'
      ) u_row
    ), '[]'::jsonb),
    'timeline_items', coalesce((
      select jsonb_agg(t_row order by t_row.target_date asc, t_row.kind asc, t_row.id asc)
      from (
        -- 1. Sub-Event dates
        select
          se.id,
          'EVENT'::text as kind,
          se.event_date as target_date,
          se.name as title,
          aw.name as unit_name,
          aw.workspace_id,
          'TERJADWAL'::text as status,
          (se.event_date < v_today) as overdue,
          ('/workspace/' || aw.workspace_id::text || '/events/' || se.id::text) as href
        from private.accessible_workspaces_for(actor_id) aw
        join public.event_sub_events se on se.workspace_id = aw.workspace_id
        where aw.kind = 'ORGANISASI'
          and se.event_date is not null
          and (private.has_full_event_scope(aw.position) or se.id = aw.sub_event_id)

        union all

        -- 2. Perizinan 39 HMD target dates
        select
          p.id,
          'PERMIT'::text as kind,
          p.target_date,
          (p.unit_name || ' — ' || p.title) as title,
          aw.name as unit_name,
          aw.workspace_id,
          p.stage::text as status,
          (p.stage <> 'TERBIT' and p.target_date < v_today) as overdue,
          ('/workspace/' || aw.workspace_id::text || '/ops?tab=perizinan') as href
        from private.accessible_workspaces_for(actor_id) aw
        join ops_core.permits p on p.workspace_id = aw.workspace_id
        where aw.kind = 'ORGANISASI'
          and p.target_date is not null
          and (private.has_full_event_scope(aw.position) or p.sub_event_id is null or p.sub_event_id = aw.sub_event_id)

        union all

        -- 3. Deliverables Sponsor due dates
        select
          s.id,
          'SPONSOR'::text as kind,
          s.due_date as target_date,
          (s.sponsor_name || ' — ' || s.obligation) as title,
          aw.name as unit_name,
          aw.workspace_id,
          s.status::text as status,
          (s.status <> 'SELESAI' and s.due_date < v_today) as overdue,
          ('/workspace/' || aw.workspace_id::text || '/ops?tab=sponsor') as href
        from private.accessible_workspaces_for(actor_id) aw
        join ops_core.sponsor_deliverables s on s.workspace_id = aw.workspace_id
        where aw.kind = 'ORGANISASI'
          and s.due_date is not null

        union all

        -- 4. Active Request Lintas Divisi due dates
        select
          r.id,
          'REQUEST'::text as kind,
          r.due_date as target_date,
          r.title,
          tgt.name as unit_name,
          r.target_workspace_id as workspace_id,
          r.status::text as status,
          (r.status in ('PENDING', 'APPROVED', 'IN_PROGRESS', 'REVISION_REQUESTED') and r.due_date < v_today) as overdue,
          '/workspace/requests'::text as href
        from requests_ops.service_requests r
        join public.workspaces tgt on tgt.id = r.target_workspace_id
        where r.org_root_id in (select private.user_org_roots(actor_id))
          and r.due_date is not null
          and r.status in ('PENDING', 'APPROVED', 'IN_PROGRESS', 'REVISION_REQUESTED')
          and (
            private.is_org_executive(r.org_root_id, actor_id)
            or r.requester_id = actor_id
            or private.is_target_unit_member(r.target_workspace_id, actor_id)
          )
      ) as t_row
    ), '[]'::jsonb),
    'forda_regions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id,
        'workspace_id', aw.workspace_id,
        'workspace_name', aw.name,
        'region_name', f.region_name,
        'province_code', f.province_code,
        'coordinator', f.coordinator,
        'school_permit_status', f.school_permit_status,
        'target_participants', f.target_participants,
        'confirmed_participants', f.confirmed_participants,
        'subsidy_status', f.subsidy_status,
        'drive_url', f.drive_url,
        'note', f.note,
        'updated_at', f.updated_at
      ) order by lower(f.region_name), f.id)
      from private.accessible_workspaces_for(actor_id) aw
      join ops_core.forda_regions f on f.workspace_id = aw.workspace_id
      where aw.kind = 'ORGANISASI'
    ), '[]'::jsonb)
  );
end;
$$;

-- ============================================================================
-- 5. LAPORAN KINERJA DATA RIIL & UPGRADE PAKET ESTAFET 2029
-- ============================================================================

create or replace function public.org_performance_report()
returns jsonb
language plpgsql stable security definer
set search_path = ''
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

  -- Metrik Request Lintas Divisi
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

  -- Metrik Rapat & Presensi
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

  -- Metrik Forda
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

  -- Metrik Event Hub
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

  -- Metrik Perizinan 39 HMD
  select
    count(*)::integer,
    count(*) filter (where p.stage = 'TERBIT')::integer
  into v_permits_total, v_permits_issued
  from private.accessible_workspaces_for(actor_id) aw
  join ops_core.permits p on p.workspace_id = aw.workspace_id
  where aw.kind = 'ORGANISASI'
    and (private.has_full_event_scope(aw.position) or p.sub_event_id is null or p.sub_event_id = aw.sub_event_id);

  -- Metrik Deliverables Sponsor
  select
    count(*)::integer,
    count(*) filter (where s.status = 'SELESAI')::integer
  into v_sponsors_total, v_sponsors_done
  from private.accessible_workspaces_for(actor_id) aw
  join ops_core.sponsor_deliverables s on s.workspace_id = aw.workspace_id
  where aw.kind = 'ORGANISASI';

  -- Metrik Keuangan HANYA untuk Kasubdiv/Wakasubdiv ke atas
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

-- Perkaya handoff_snapshot dengan ringkasan SLA Request & Rapat (100% bebas PII)
create or replace function public.handoff_snapshot(p_workspace uuid)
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

-- ============================================================================
-- 6. HAK EKSEKUSI RPC & HELPER PRIVATE
-- ============================================================================

revoke all on function
  private.generate_checkin_code()
  from public, anon, authenticated;

revoke all on function
  public.service_request_notify_context(uuid),
  public.service_request_record_wa(uuid, text, text),
  public.meetings_list(integer),
  public.meeting_create(jsonb),
  public.meeting_checkin(text, text),
  public.meeting_update(uuid, jsonb),
  public.org_command_timeline(),
  public.org_performance_report()
  from public, anon, authenticated;

grant execute on function
  public.service_request_notify_context(uuid),
  public.service_request_record_wa(uuid, text, text),
  public.meetings_list(integer),
  public.meeting_create(jsonb),
  public.meeting_checkin(text, text),
  public.meeting_update(uuid, jsonb),
  public.org_command_timeline(),
  public.org_performance_report()
  to authenticated;
