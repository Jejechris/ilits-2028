-- Migrasi 34: Wave 3 Final — Jalur Komando & Kuota SDM 722, Milestone Gate Tracker,
-- Matriks 4 Tanda Tangan BEM ITS, Serah-Terima AV SFSxLTE, Eskalasi & Kuota Delegasi HMD,
-- serta Screen Cue & Batas Turnaround Rotasi Rundown.

-- ============================================================================
-- 1. JALUR KOMANDO (`BPH`/`INTERNAL`/`EXTERNAL`) & KUOTA SDM (`public.workspaces`)
-- ============================================================================

alter table public.workspaces
  add column if not exists command_track text not null default 'INTERNAL',
  add column if not exists headcount_quota jsonb not null default '{}'::jsonb;

alter table public.workspaces
  drop constraint if exists workspaces_command_track_check,
  drop constraint if exists workspaces_headcount_quota_check;

alter table public.workspaces
  add constraint workspaces_command_track_check
    check (command_track in ('BPH', 'INTERNAL', 'EXTERNAL', 'PERSONAL')),
  add constraint workspaces_headcount_quota_check
    check (
      jsonb_typeof(headcount_quota) = 'object'
      and octet_length(headcount_quota::text) <= 2048
    );

-- Backfill aman untuk workspace eksisting agar jalur komando konsisten
update public.workspaces
set command_track = 'PERSONAL'
where kind = 'PERSONAL'
  and command_track <> 'PERSONAL';

update public.workspaces
set command_track = 'BPH'
where kind = 'ORGANISASI'
  and unit_type = 'EXECUTIVE'
  and command_track = 'INTERNAL';

-- Helper deterministik menghitung total kuota SDM dari objek JSONB jabatan resmi
create or replace function private.headcount_quota_total(p_quota jsonb)
returns integer
language plpgsql immutable
set search_path = ''
as $$
declare
  v_total integer := 0;
  v_key text;
  v_val text;
begin
  if p_quota is null or jsonb_typeof(p_quota) <> 'object' then
    return 0;
  end if;

  for v_key, v_val in
    select key, value from jsonb_each_text(p_quota)
  loop
    if v_key in ('PO', 'BPH', 'KADIV', 'WAKADIV', 'KASUBDIV', 'WAKASUBDIV', 'STAFF_AHLI', 'STAFF')
       and v_val ~ '^[0-9]{1,4}$' then
      v_total := v_total + v_val::integer;
    end if;
  end loop;

  return v_total;
end;
$$;

-- Helper sanitasi JSONB kuota SDM (hanya jabatan resmi & angka 0..500)
create or replace function private.sanitize_headcount_quota(p_quota jsonb)
returns jsonb
language plpgsql immutable
set search_path = ''
as $$
declare
  v_result jsonb := '{}'::jsonb;
  v_key text;
  v_val text;
  v_num integer;
begin
  if p_quota is null then
    return '{}'::jsonb;
  end if;
  if jsonb_typeof(p_quota) <> 'object' or octet_length(p_quota::text) > 2048 then
    raise exception 'Format kuota SDM harus berupa objek JSON yang valid.';
  end if;

  for v_key, v_val in
    select key, value from jsonb_each_text(p_quota)
  loop
    v_key := upper(btrim(v_key));
    if v_key not in ('PO', 'BPH', 'KADIV', 'WAKADIV', 'KASUBDIV', 'WAKASUBDIV', 'STAFF_AHLI', 'STAFF') then
      raise exception 'Jabatan kuota SDM tidak dikenal: %.', v_key;
    end if;
    if v_val is null or btrim(v_val) = '' then
      continue;
    end if;
    if btrim(v_val) !~ '^[0-9]{1,3}$' then
      raise exception 'Nilai kuota SDM untuk % harus bilangan bulat antara 0 dan 500.', v_key;
    end if;
    v_num := btrim(v_val)::integer;
    if v_num < 0 or v_num > 500 then
      raise exception 'Nilai kuota SDM untuk % harus antara 0 dan 500.', v_key;
    end if;
    v_result := v_result || jsonb_build_object(v_key, v_num);
  end loop;

  return v_result;
end;
$$;

-- RPC pengaturan jalur komando & kuota SDM oleh admin unit / PO / BPH
create or replace function public.workspace_update_structure(
  p_workspace uuid,
  p_command_track text default null,
  p_headcount_quota jsonb default null
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  v_ws public.workspaces;
  v_eff_role public.workspace_role;
  v_track text;
  v_quota jsonb;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  if p_workspace is null then
    raise exception 'ID workspace wajib diisi.';
  end if;

  select * into v_ws from public.workspaces where id = p_workspace;
  if not found then
    raise exception 'Workspace tidak ditemukan.' using errcode = '42501';
  end if;

  if v_ws.kind <> 'ORGANISASI' then
    raise exception 'Pengaturan jalur komando & kuota SDM hanya berlaku untuk workspace organisasi.';
  end if;

  select em.role into v_eff_role from private.effective_membership(p_workspace, actor_id) em;
  if v_eff_role is distinct from 'ADMIN' then
    raise exception 'Hanya PO, BPH, Kadiv, atau Wakadiv yang dapat mengubah jalur komando dan kuota SDM.' using errcode = '42501';
  end if;

  v_track := coalesce(nullif(upper(btrim(coalesce(p_command_track, ''))), ''), v_ws.command_track);
  if v_track not in ('BPH', 'INTERNAL', 'EXTERNAL') then
    raise exception 'Jalur komando organisasi harus BPH, INTERNAL, atau EXTERNAL.';
  end if;

  if p_headcount_quota is not null then
    v_quota := private.sanitize_headcount_quota(p_headcount_quota);
  else
    v_quota := v_ws.headcount_quota;
  end if;

  update public.workspaces
  set command_track = v_track,
      headcount_quota = v_quota
  where id = p_workspace;

  return jsonb_build_object(
    'id', p_workspace,
    'command_track', v_track,
    'headcount_quota', v_quota,
    'headcount_quota_total', private.headcount_quota_total(v_quota)
  );
end;
$$;

-- Perbarui `public.workspace_list_accessible` agar menyertakan command_track & kuota SDM
create or replace function public.workspace_list_accessible()
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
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
          and r.status in ('PENDING', 'APPROVED', 'IN_PROGRESS', 'REVISION_REQUESTED')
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
        where r.status in ('PENDING', 'APPROVED', 'IN_PROGRESS', 'REVISION_REQUESTED')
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
        'command_track', ws.command_track,
        'headcount_quota', coalesce(ws.headcount_quota, '{}'::jsonb),
        'headcount_quota_total', private.headcount_quota_total(ws.headcount_quota),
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
      join public.workspaces ws on ws.id = aw.workspace_id
    ), '[]'::jsonb)
  );
end;
$$;

-- ============================================================================
-- 2. MILESTONE TRACKER BERBASIS MOMEN (`ops_core.org_milestones`)
-- ============================================================================

create table if not exists ops_core.org_milestones (
  id uuid primary key default gen_random_uuid(),
  org_root_id uuid not null references public.workspaces(id) on delete cascade,
  phase_number smallint not null check (phase_number between 1 and 5),
  milestone_title text not null check (char_length(btrim(milestone_title)) between 2 and 160),
  start_gate_label text check (start_gate_label is null or char_length(btrim(start_gate_label)) <= 120),
  end_gate_label text check (end_gate_label is null or char_length(btrim(end_gate_label)) <= 120),
  target_workspace_id uuid references public.workspaces(id) on delete set null,
  task_summary text not null check (char_length(btrim(task_summary)) between 2 and 1000),
  output_doc_url text check (
    output_doc_url is null
    or (
      char_length(output_doc_url) <= 500
      and output_doc_url ~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/[^\s|<>"'']+$'
    )
  ),
  status text not null default 'BELUM' check (status in ('BELUM', 'PROSES', 'SUDAH')),
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp()
);

-- Covering index pada SELURUH foreign key (`org_root_id`, `target_workspace_id`, `updated_by`)
create index if not exists idx_org_milestones_org_root_phase
  on ops_core.org_milestones (org_root_id, phase_number, status, created_at desc);
create index if not exists idx_org_milestones_target_workspace_id
  on ops_core.org_milestones (target_workspace_id);
create index if not exists idx_org_milestones_updated_by
  on ops_core.org_milestones (updated_by);

alter table ops_core.org_milestones enable row level security;
revoke all on table ops_core.org_milestones from public, anon, authenticated;

-- RPC daftar milestone organisasi (opsional filter jalur komando)
create or replace function public.org_milestones_list(p_track text default null)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  v_track text := nullif(upper(btrim(coalesce(p_track, ''))), '');
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  if v_track is not null and v_track not in ('BPH', 'INTERNAL', 'EXTERNAL') then
    raise exception 'Filter jalur komando harus BPH, INTERNAL, atau EXTERNAL.';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id,
      'org_root_id', m.org_root_id,
      'phase_number', m.phase_number,
      'milestone_title', m.milestone_title,
      'start_gate_label', m.start_gate_label,
      'end_gate_label', m.end_gate_label,
      'target_workspace_id', m.target_workspace_id,
      'target_workspace_name', coalesce(tgt.name, 'Lintas Organisasi (BPH)'),
      'command_track', coalesce(tgt.command_track, 'BPH'),
      'task_summary', m.task_summary,
      'output_doc_url', m.output_doc_url,
      'status', m.status,
      'updated_by', private.display_label(up.full_name, uu.email),
      'updated_at', m.updated_at,
      'can_edit', (
        private.is_org_executive(m.org_root_id, actor_id)
        or (
          m.target_workspace_id is not null
          and exists (
            select 1
            from private.accessible_workspaces_for(actor_id) aw
            where aw.workspace_id = m.target_workspace_id
              and private.has_full_event_scope(aw.position)
          )
        )
      ),
      'can_delete', (
        private.is_org_executive(m.org_root_id, actor_id)
        or (
          m.target_workspace_id is not null
          and exists (
            select 1
            from private.accessible_workspaces_for(actor_id) aw
            where aw.workspace_id = m.target_workspace_id
              and private.is_org_admin_position(aw.position)
          )
        )
      )
    ) order by m.phase_number asc, case m.status when 'BELUM' then 1 when 'PROSES' then 2 else 3 end, m.created_at asc, m.id asc)
    from ops_core.org_milestones m
    left join public.workspaces tgt on tgt.id = m.target_workspace_id
    left join auth.users uu on uu.id = m.updated_by
    left join public.profiles up on up.id = m.updated_by
    where m.org_root_id in (select private.user_org_roots(actor_id))
      and (v_track is null or coalesce(tgt.command_track, 'BPH') = v_track)
      and (
        private.is_org_executive(m.org_root_id, actor_id)
        or m.target_workspace_id is null
        or exists (
          select 1
          from private.accessible_workspaces_for(actor_id) aw
          where aw.workspace_id = m.target_workspace_id
        )
      )
  ), '[]'::jsonb);
end;
$$;

-- RPC simpan / perbarui / hapus milestone organisasi
create or replace function public.org_milestone_save(p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  v_action text := upper(btrim(coalesce(p_input->>'action', 'SAVE')));
  v_id uuid := null;
  v_existing ops_core.org_milestones;
  v_target_ws uuid := null;
  v_org_root uuid := null;
  v_phase_raw text := btrim(coalesce(p_input->>'phase_number', '1'));
  v_phase smallint := 1;
  v_title text := btrim(coalesce(p_input->>'milestone_title', ''));
  v_start_gate text := nullif(btrim(coalesce(p_input->>'start_gate_label', '')), '');
  v_end_gate text := nullif(btrim(coalesce(p_input->>'end_gate_label', '')), '');
  v_summary text := btrim(coalesce(p_input->>'task_summary', ''));
  v_doc_url text := nullif(btrim(coalesce(p_input->>'output_doc_url', '')), '');
  v_status text := upper(btrim(coalesce(p_input->>'status', 'BELUM')));
  v_saved_id uuid;
  v_can_write boolean := false;
  v_can_delete boolean := false;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  if p_input is null or jsonb_typeof(p_input) <> 'object' then
    raise exception 'Format data milestone organisasi tidak valid.';
  end if;

  if nullif(btrim(coalesce(p_input->>'id', '')), '') is not null then
    begin
      v_id := btrim(p_input->>'id')::uuid;
    exception when invalid_text_representation then
      raise exception 'ID milestone tidak valid.';
    end;
  end if;

  if v_action = 'DELETE' then
    if v_id is null then
      raise exception 'ID milestone wajib diisi untuk menghapus.';
    end if;

    select * into v_existing from ops_core.org_milestones where id = v_id;
    if not found then
      raise exception 'Milestone tidak ditemukan.';
    end if;

    v_can_delete := private.is_org_executive(v_existing.org_root_id, actor_id)
      or (
        v_existing.target_workspace_id is not null
        and exists (
          select 1 from private.accessible_workspaces_for(actor_id) aw
          where aw.workspace_id = v_existing.target_workspace_id
            and private.is_org_admin_position(aw.position)
        )
      );

    if not v_can_delete then
      raise exception 'Hanya PO, BPH, Kadiv, atau Wakadiv unit terkait yang dapat menghapus milestone.' using errcode = '42501';
    end if;

    delete from ops_core.org_milestones where id = v_id returning id into v_saved_id;
    return v_saved_id;
  end if;

  if nullif(btrim(coalesce(p_input->>'target_workspace_id', '')), '') is not null then
    begin
      v_target_ws := btrim(p_input->>'target_workspace_id')::uuid;
    exception when invalid_text_representation then
      raise exception 'ID unit target milestone tidak valid.';
    end;
    v_org_root := private.org_root_for(v_target_ws);
    if v_org_root is null or v_org_root not in (select private.user_org_roots(actor_id)) then
      raise exception 'Unit target milestone berada di luar organisasi Anda.' using errcode = '42501';
    end if;
  else
    select r into v_org_root from private.user_org_roots(actor_id) as r limit 1;
    if v_org_root is null then
      raise exception 'Anda belum tergabung dalam workspace organisasi.' using errcode = '42501';
    end if;
  end if;

  v_can_write := private.is_org_executive(v_org_root, actor_id)
    or (
      v_target_ws is not null
      and exists (
        select 1 from private.accessible_workspaces_for(actor_id) aw
        where aw.workspace_id = v_target_ws
          and private.has_full_event_scope(aw.position)
      )
    );

  if not v_can_write then
    raise exception 'Hanya PO/BPH atau Staff Ahli ke atas pada unit target yang dapat mengelola milestone.' using errcode = '42501';
  end if;

  if v_phase_raw !~ '^[1-5]$' then
    raise exception 'Fase milestone harus berupa angka 1 sampai 5.';
  end if;
  v_phase := v_phase_raw::smallint;

  if char_length(v_title) not between 2 and 160 then
    raise exception 'Judul milestone harus antara 2 dan 160 karakter.';
  end if;
  if v_start_gate is not null and char_length(v_start_gate) > 120 then
    raise exception 'Label momen mulai maksimal 120 karakter.';
  end if;
  if v_end_gate is not null and char_length(v_end_gate) > 120 then
    raise exception 'Label momen batas maksimal 120 karakter.';
  end if;
  if char_length(v_summary) not between 2 and 1000 then
    raise exception 'Ringkasan tugas milestone harus antara 2 dan 1000 karakter.';
  end if;
  if v_doc_url is not null and (
    char_length(v_doc_url) > 500
    or v_doc_url !~* '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/[^\s|<>"'']+$'
  ) then
    raise exception 'Tautan output milestone harus menggunakan HTTPS Google Drive, Docs, atau Canva.';
  end if;
  if v_status not in ('BELUM', 'PROSES', 'SUDAH') then
    raise exception 'Status milestone harus BELUM, PROSES, atau SUDAH.';
  end if;

  if v_id is null then
    insert into ops_core.org_milestones (
      org_root_id, phase_number, milestone_title, start_gate_label, end_gate_label,
      target_workspace_id, task_summary, output_doc_url, status, updated_by
    ) values (
      v_org_root, v_phase, v_title, v_start_gate, v_end_gate,
      v_target_ws, v_summary, v_doc_url, v_status, actor_id
    )
    returning id into v_saved_id;
  else
    select * into v_existing from ops_core.org_milestones where id = v_id;
    if not found or v_existing.org_root_id <> v_org_root then
      raise exception 'Milestone tidak ditemukan di organisasi Anda.';
    end if;

    update ops_core.org_milestones
    set phase_number = v_phase,
        milestone_title = v_title,
        start_gate_label = v_start_gate,
        end_gate_label = v_end_gate,
        target_workspace_id = v_target_ws,
        task_summary = v_summary,
        output_doc_url = v_doc_url,
        status = v_status,
        updated_by = actor_id,
        updated_at = statement_timestamp()
    where id = v_id
    returning id into v_saved_id;
  end if;

  return v_saved_id;
end;
$$;

-- Perbarui `public.org_command_timeline` agar memuat jalur komando, kuota SDM, dan org_milestones
create or replace function public.org_command_timeline()
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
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
          ws.command_track,
          (select count(*)::integer from public.workspace_members wm where wm.workspace_id = aw.workspace_id) as member_count,
          private.headcount_quota_total(ws.headcount_quota) as headcount_quota_total,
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
        join public.workspaces ws on ws.id = aw.workspace_id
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
    ), '[]'::jsonb),
    'org_milestones', public.org_milestones_list(null),
    'manageable_units', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', aw.workspace_id,
        'name', aw.name,
        'unit_type', aw.unit_type,
        'command_track', ws.command_track
      ) order by
        case ws.command_track when 'BPH' then 1 when 'INTERNAL' then 2 when 'EXTERNAL' then 3 else 4 end,
        lower(aw.name),
        aw.workspace_id
      )
      from private.accessible_workspaces_for(actor_id) aw
      join public.workspaces ws on ws.id = aw.workspace_id
      where aw.kind = 'ORGANISASI'
        and private.has_full_event_scope(aw.position)
    ), '[]'::jsonb)
  );
end;
$$;

-- Perbarui `public.org_performance_report` agar memuat rasio keterisian SDM per jalur & unit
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

  v_hc_filled integer := 0;
  v_hc_distinct integer := 0;
  v_hc_quota integer := 0;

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

  -- Agregasi keterisian SDM per jalur komando & unit terpantau
  select
    coalesce(sum((select count(*)::integer from public.workspace_members wm where wm.workspace_id = aw.workspace_id)), 0)::integer,
    coalesce(sum(private.headcount_quota_total(ws.headcount_quota)), 0)::integer
  into v_hc_filled, v_hc_quota
  from private.accessible_workspaces_for(actor_id) aw
  join public.workspaces ws on ws.id = aw.workspace_id
  where aw.kind = 'ORGANISASI';

  select count(distinct wm.user_id)::integer into v_hc_distinct
  from private.accessible_workspaces_for(actor_id) aw
  join public.workspace_members wm on wm.workspace_id = aw.workspace_id
  where aw.kind = 'ORGANISASI';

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
    'headcount', jsonb_build_object(
      'total_filled', v_hc_filled,
      'distinct_members', v_hc_distinct,
      'total_quota', v_hc_quota,
      'fill_rate', case when v_hc_quota > 0 then least(100, round((v_hc_filled::numeric / v_hc_quota) * 100)::integer) else 0 end,
      'by_track', coalesce((
        select jsonb_agg(jsonb_build_object(
          'track', tr.command_track,
          'unit_count', tr.unit_count,
          'filled', tr.filled,
          'quota', tr.quota,
          'fill_rate', case when tr.quota > 0 then least(100, round((tr.filled::numeric / tr.quota) * 100)::integer) else 0 end
        ) order by case tr.command_track when 'BPH' then 1 when 'INTERNAL' then 2 when 'EXTERNAL' then 3 else 4 end)
        from (
          select
            ws.command_track,
            count(*)::integer as unit_count,
            coalesce(sum((select count(*)::integer from public.workspace_members wm where wm.workspace_id = aw.workspace_id)), 0)::integer as filled,
            coalesce(sum(private.headcount_quota_total(ws.headcount_quota)), 0)::integer as quota
          from private.accessible_workspaces_for(actor_id) aw
          join public.workspaces ws on ws.id = aw.workspace_id
          where aw.kind = 'ORGANISASI'
          group by ws.command_track
        ) tr
      ), '[]'::jsonb),
      'by_unit', coalesce((
        select jsonb_agg(jsonb_build_object(
          'workspace_id', u.workspace_id,
          'name', u.name,
          'unit_type', u.unit_type,
          'command_track', u.command_track,
          'filled', u.filled,
          'quota', u.quota,
          'fill_rate', case when u.quota > 0 then least(100, round((u.filled::numeric / u.quota) * 100)::integer) else 0 end
        ) order by
          case u.command_track when 'BPH' then 1 when 'INTERNAL' then 2 when 'EXTERNAL' then 3 else 4 end,
          lower(u.name),
          u.workspace_id
        )
        from (
          select
            aw.workspace_id,
            aw.name,
            aw.unit_type,
            ws.command_track,
            (select count(*)::integer from public.workspace_members wm where wm.workspace_id = aw.workspace_id) as filled,
            private.headcount_quota_total(ws.headcount_quota) as quota
          from private.accessible_workspaces_for(actor_id) aw
          join public.workspaces ws on ws.id = aw.workspace_id
          where aw.kind = 'ORGANISASI'
        ) u
      ), '[]'::jsonb)
    ),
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

-- ============================================================================
-- 3. MATRIKS 4 TANDA TANGAN BEM ITS (`requests_ops.service_requests`)
-- ============================================================================

alter table requests_ops.service_requests
  add column if not exists signoff_matrix jsonb not null default '{}'::jsonb,
  add column if not exists letter_template_type text;

alter table requests_ops.service_requests
  drop constraint if exists service_requests_signoff_matrix_check,
  drop constraint if exists service_requests_letter_template_type_check;

alter table requests_ops.service_requests
  add constraint service_requests_signoff_matrix_check
    check (
      jsonb_typeof(signoff_matrix) = 'object'
      and octet_length(signoff_matrix::text) <= 1024
    ),
  add constraint service_requests_letter_template_type_check
    check (
      letter_template_type is null
      or letter_template_type in (
        'PENGAJUAN_DOSEN_KADEP',
        'UNDANGAN_DOSEN_ODL',
        'UNDANGAN_DEKAN_ENDPO',
        'UNDANGAN_BEMF',
        'UNDANGAN_HMD_GABUNGAN',
        'UNDANGAN_GLADI',
        'SPK_PANITIA',
        'LAINNYA'
      )
    );

-- Sanitasi 4 penanda tangan resmi BEM ITS (Ketupel, Menlu, Menko, PresBEM)
create or replace function private.sanitize_signoff_matrix(p_raw jsonb)
returns jsonb
language plpgsql immutable
set search_path = ''
as $$
begin
  if p_raw is null or jsonb_typeof(p_raw) <> 'object' then
    return '{}'::jsonb;
  end if;

  return jsonb_build_object(
    'ketupel_signed', coalesce(lower(btrim(coalesce(p_raw->>'ketupel_signed', 'false'))) = 'true', false),
    'menlu_signed', coalesce(lower(btrim(coalesce(p_raw->>'menlu_signed', 'false'))) = 'true', false),
    'menko_signed', coalesce(lower(btrim(coalesce(p_raw->>'menko_signed', 'false'))) = 'true', false),
    'presbem_signed', coalesce(lower(btrim(coalesce(p_raw->>'presbem_signed', 'false'))) = 'true', false)
  );
end;
$$;

-- Perbarui `public.service_requests_list` untuk menyertakan `signoff_matrix` & `letter_template_type`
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
          r.letter_template_type,
          coalesce(r.signoff_matrix, '{}'::jsonb) as signoff_matrix,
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

-- Perbarui `public.service_request_create` untuk mendukung `signoff_matrix` & `letter_template_type`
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
  v_letter_template text := nullif(upper(btrim(coalesce(p_input->>'letter_template_type', ''))), '');
  v_signoff_matrix jsonb := '{}'::jsonb;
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

  if v_letter_template is null and v_request_kind = 'SPK_PANITIA' then
    v_letter_template := 'SPK_PANITIA';
  end if;

  if v_letter_template is not null and v_letter_template not in (
    'PENGAJUAN_DOSEN_KADEP', 'UNDANGAN_DOSEN_ODL', 'UNDANGAN_DEKAN_ENDPO',
    'UNDANGAN_BEMF', 'UNDANGAN_HMD_GABUNGAN', 'UNDANGAN_GLADI', 'SPK_PANITIA', 'LAINNYA'
  ) then
    raise exception 'Jenis template surat resmi tidak valid.';
  end if;

  if v_request_kind = 'PERSURATAN_BIROKRASI' then
    v_signoff_matrix := private.sanitize_signoff_matrix(coalesce(p_input->'signoff_matrix', '{}'::jsonb));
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
    letter_template_type,
    signoff_matrix,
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
    v_letter_template,
    v_signoff_matrix,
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

-- Perbarui `public.service_request_transition` untuk mendukung update `signoff_matrix` & `letter_template_type`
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
  v_letter_template text := null;
  v_signoff_matrix jsonb := null;
  v_draft_doc_url text := null;
  v_signed_doc_url text := null;
  v_signed_count integer := 0;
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
    if v_meta ? 'letter_template_type' then
      v_letter_template := nullif(upper(btrim(coalesce(v_meta->>'letter_template_type', ''))), '');
      if v_letter_template is not null and v_letter_template not in (
        'PENGAJUAN_DOSEN_KADEP', 'UNDANGAN_DOSEN_ODL', 'UNDANGAN_DEKAN_ENDPO',
        'UNDANGAN_BEMF', 'UNDANGAN_HMD_GABUNGAN', 'UNDANGAN_GLADI', 'SPK_PANITIA', 'LAINNYA'
      ) then
        raise exception 'Jenis template surat resmi tidak valid.';
      end if;
    end if;
    if v_meta ? 'signoff_matrix' then
      if jsonb_typeof(v_meta->'signoff_matrix') <> 'object' then
        raise exception 'Format matriks 4 tanda tangan BEM ITS tidak valid.';
      end if;
      v_signoff_matrix := private.sanitize_signoff_matrix(v_meta->'signoff_matrix');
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
        letter_template_type = case when v_meta is not null and v_meta ? 'letter_template_type' then v_letter_template else letter_template_type end,
        signoff_matrix = case when v_meta is not null and v_meta ? 'signoff_matrix' and req.request_kind = 'PERSURATAN_BIROKRASI' then v_signoff_matrix else signoff_matrix end,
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
        letter_template_type = case when v_meta ? 'letter_template_type' then v_letter_template else letter_template_type end,
        signoff_matrix = case when v_meta ? 'signoff_matrix' and req.request_kind = 'PERSURATAN_BIROKRASI' then v_signoff_matrix else signoff_matrix end,
        draft_doc_url = case when v_meta ? 'draft_doc_url' then v_draft_doc_url else draft_doc_url end,
        signed_doc_url = case when v_meta ? 'signed_doc_url' then v_signed_doc_url else signed_doc_url end,
        updated_at = statement_timestamp()
    where id = req.id;

    -- Catat progres 4 TTD BEM ITS di jejak audit bila tidak ada catatan manual
    if v_note is null and req.request_kind = 'PERSURATAN_BIROKRASI' and v_signoff_matrix is not null then
      v_signed_count :=
        (case when coalesce((v_signoff_matrix->>'ketupel_signed')::boolean, false) then 1 else 0 end)
        + (case when coalesce((v_signoff_matrix->>'menlu_signed')::boolean, false) then 1 else 0 end)
        + (case when coalesce((v_signoff_matrix->>'menko_signed')::boolean, false) then 1 else 0 end)
        + (case when coalesce((v_signoff_matrix->>'presbem_signed')::boolean, false) then 1 else 0 end);
      v_note := format('Pembaruan progres 4 TTD BEM ITS (%s/4 selesai).', v_signed_count);
    end if;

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

-- ============================================================================
-- 4. TUTUP CELAH GLADI: SERAH-TERIMA AV SFS x LTE & ESKALASI/KUOTA HMD (`ops_core`)
-- ============================================================================

alter table ops_core.venue_allocations
  add column if not exists opening_priority_order smallint,
  add column if not exists av_checked_by_lte boolean not null default false,
  add column if not exists av_checked_at timestamptz,
  add column if not exists mic_count smallint not null default 2,
  add column if not exists av_check_notes text;

alter table ops_core.venue_allocations
  drop constraint if exists venue_allocations_opening_priority_order_check,
  drop constraint if exists venue_allocations_mic_count_check,
  drop constraint if exists venue_allocations_av_check_notes_check;

alter table ops_core.venue_allocations
  add constraint venue_allocations_opening_priority_order_check
    check (opening_priority_order is null or opening_priority_order between 1 and 50),
  add constraint venue_allocations_mic_count_check
    check (mic_count between 0 and 50),
  add constraint venue_allocations_av_check_notes_check
    check (av_check_notes is null or char_length(btrim(av_check_notes)) <= 500);

alter table ops_core.stakeholder_directory
  add column if not exists responsiveness_status text not null default 'RESPONSIF',
  add column if not exists internal_connector_label text,
  add column if not exists delegation_quota smallint not null default 7,
  add column if not exists confirmed_delegates_count smallint not null default 0;

alter table ops_core.stakeholder_directory
  drop constraint if exists stakeholder_directory_responsiveness_status_check,
  drop constraint if exists stakeholder_directory_internal_connector_label_check,
  drop constraint if exists stakeholder_directory_delegation_quota_check,
  drop constraint if exists stakeholder_directory_confirmed_delegates_count_check;

alter table ops_core.stakeholder_directory
  add constraint stakeholder_directory_responsiveness_status_check
    check (responsiveness_status in ('RESPONSIF', 'LAMBAT', 'BUTUH_ESKALASI_INTERNAL')),
  add constraint stakeholder_directory_internal_connector_label_check
    check (internal_connector_label is null or char_length(btrim(internal_connector_label)) <= 140),
  add constraint stakeholder_directory_delegation_quota_check
    check (delegation_quota between 0 and 200),
  add constraint stakeholder_directory_confirmed_delegates_count_check
    check (confirmed_delegates_count between 0 and 500);

-- Perbarui `public.ops_overview` untuk kolom AV SFSxLTE & eskalasi/kuota delegasi HMD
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
        'opening_priority_order', v.opening_priority_order,
        'av_checked_by_lte', v.av_checked_by_lte,
        'av_checked_at', v.av_checked_at,
        'mic_count', v.mic_count,
        'av_check_notes', v.av_check_notes,
        'survey_status', v.survey_status,
        'surveyed_at', v.surveyed_at,
        'updated_by', private.display_label(acc_prof.full_name, account.email),
        'updated_at', v.updated_at
      ) order by v.opening_priority_order nulls last, v.faculty_code, lower(v.department_name), v.sub_event_type, v.id)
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
        'responsiveness_status', st.responsiveness_status,
        'internal_connector_label', st.internal_connector_label,
        'delegation_quota', st.delegation_quota,
        'confirmed_delegates_count', st.confirmed_delegates_count,
        'notes', st.notes,
        'updated_by', private.display_label(acc_prof.full_name, account.email),
        'updated_at', st.updated_at
      ) order by
        case st.responsiveness_status when 'BUTUH_ESKALASI_INTERNAL' then 1 when 'LAMBAT' then 2 else 3 end,
        st.faculty_code, st.role_type, lower(st.full_name_with_title), st.id)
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

-- Perbarui `public.ops_venue_save` untuk serah-terima AV SFS x LTE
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
  v_opening_prio_raw text := nullif(btrim(coalesce(p_input->>'opening_priority_order', '')), '');
  v_opening_prio smallint := null;
  v_av_checked boolean := coalesce(lower(btrim(coalesce(p_input->>'av_checked_by_lte', 'false'))) = 'true', false);
  v_av_checked_at timestamptz := null;
  v_mic_raw text := nullif(btrim(coalesce(p_input->>'mic_count', '')), '');
  v_mic_count smallint := 2;
  v_av_notes text := nullif(btrim(coalesce(p_input->>'av_check_notes', '')), '');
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
  if v_opening_prio_raw is not null then
    if v_opening_prio_raw !~ '^[0-9]{1,2}$' then
      raise exception 'Prioritas pembukaan ruangan (04.00 WIB) harus angka bulat 1 sampai 50.';
    end if;
    v_opening_prio := v_opening_prio_raw::smallint;
    if v_opening_prio < 1 or v_opening_prio > 50 then
      raise exception 'Prioritas pembukaan ruangan harus antara 1 dan 50.';
    end if;
  end if;
  if v_mic_raw is not null then
    if v_mic_raw !~ '^[0-9]{1,2}$' then
      raise exception 'Jumlah mikrofon ruangan harus angka bulat 0 sampai 50.';
    end if;
    v_mic_count := v_mic_raw::smallint;
    if v_mic_count < 0 or v_mic_count > 50 then
      raise exception 'Jumlah mikrofon ruangan harus antara 0 dan 50.';
    end if;
  end if;
  if v_av_notes is not null and char_length(v_av_notes) > 500 then
    raise exception 'Catatan cek AV LTE maksimal 500 karakter.';
  end if;
  if v_av_checked then
    v_av_checked_at := statement_timestamp();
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
      lab_sop_notes, opening_priority_order, av_checked_by_lte, av_checked_at,
      mic_count, av_check_notes, survey_status, surveyed_at, updated_by
    ) values (
      p_workspace, v_faculty, v_dept, v_hmd, v_study_programs,
      v_sub_event_type, v_primary_room, v_backup_room, v_capacity, v_max_group,
      v_can_enter_lab, v_requires_ppe, v_toa_available, v_maps_url, v_red_zone,
      v_lab_sop, v_opening_prio, v_av_checked, v_av_checked_at,
      v_mic_count, v_av_notes, v_survey_status, v_surveyed_at, auth.uid()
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
        opening_priority_order = v_opening_prio,
        av_checked_by_lte = v_av_checked,
        av_checked_at = case
          when v_av_checked then coalesce(av_checked_at, statement_timestamp())
          else null
        end,
        mic_count = v_mic_count,
        av_check_notes = v_av_notes,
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

-- Perbarui `public.ops_assistance_save` untuk eskalasi stakeholder & kuota delegasi HMD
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
  v_resp_status text;
  v_connector text;
  v_quota_raw text;
  v_quota smallint := 7;
  v_confirmed_raw text;
  v_confirmed smallint := 0;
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
    v_resp_status := upper(btrim(coalesce(p_input->>'responsiveness_status', 'RESPONSIF')));
    v_connector := nullif(btrim(coalesce(p_input->>'internal_connector_label', '')), '');
    v_quota_raw := nullif(btrim(coalesce(p_input->>'delegation_quota', '')), '');
    v_confirmed_raw := nullif(btrim(coalesce(p_input->>'confirmed_delegates_count', '')), '');
    v_notes := nullif(btrim(coalesce(p_input->>'notes', '')), '');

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
    if v_resp_status not in ('RESPONSIF', 'LAMBAT', 'BUTUH_ESKALASI_INTERNAL') then
      raise exception 'Status responsivitas stakeholder tidak valid.';
    end if;
    if v_connector is not null and char_length(v_connector) > 140 then
      raise exception 'Label penghubung internal maksimal 140 karakter.';
    end if;
    if v_quota_raw is not null then
      if v_quota_raw !~ '^[0-9]{1,3}$' then
        raise exception 'Kuota delegasi harus bilangan bulat antara 0 dan 200.';
      end if;
      v_quota := v_quota_raw::smallint;
      if v_quota < 0 or v_quota > 200 then
        raise exception 'Kuota delegasi harus antara 0 dan 200 orang.';
      end if;
    end if;
    if v_confirmed_raw is not null then
      if v_confirmed_raw !~ '^[0-9]{1,3}$' then
        raise exception 'Jumlah delegasi terkonfirmasi harus bilangan bulat antara 0 dan 500.';
      end if;
      v_confirmed := v_confirmed_raw::smallint;
      if v_confirmed < 0 or v_confirmed > 500 then
        raise exception 'Jumlah delegasi terkonfirmasi harus antara 0 dan 500 orang.';
      end if;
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
        responsiveness_status, internal_connector_label, delegation_quota, confirmed_delegates_count,
        notes, updated_by
      ) values (
        p_workspace, v_role_type, v_full_name, v_faculty,
        v_dept_org, v_sub_event_type, v_conf_status,
        v_contact_status, v_inv_url, v_ppt_mat_url,
        v_backup_avail, v_quiz_url, v_quiz_ready,
        v_resp_status, v_connector, v_quota, v_confirmed,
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
          responsiveness_status = v_resp_status,
          internal_connector_label = v_connector,
          delegation_quota = v_quota,
          confirmed_delegates_count = v_confirmed,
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

-- Perbarui `public.handoff_snapshot` agar Paket Estafet 2029 mencakup cek AV SFSxLTE & eskalasi/kuota delegasi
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
          'opening_priority_order', v.opening_priority_order,
          'av_checked_by_lte', v.av_checked_by_lte,
          'av_checked_at', v.av_checked_at,
          'mic_count', v.mic_count,
          'av_check_notes', v.av_check_notes,
          'survey_status', v.survey_status
        ) order by v.opening_priority_order nulls last, v.faculty_code, lower(v.department_name), v.sub_event_type, v.id)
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
          'quiz_ready', st.quiz_ready,
          'responsiveness_status', st.responsiveness_status,
          'internal_connector_label', st.internal_connector_label,
          'delegation_quota', st.delegation_quota,
          'confirmed_delegates_count', st.confirmed_delegates_count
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

-- ============================================================================
-- 5. ASET MEDIA LAYAR JUKJUK & BATAS TURNAROUND ROTASI (`event_ops.rundown`)
-- ============================================================================

alter table event_ops.rundown
  add column if not exists screen_cue_type text not null default 'NONE',
  add column if not exists screen_cue_notes text,
  add column if not exists max_turnaround_minutes smallint;

alter table event_ops.rundown
  drop constraint if exists rundown_screen_cue_type_check,
  drop constraint if exists rundown_screen_cue_notes_check,
  drop constraint if exists rundown_max_turnaround_minutes_check;

alter table event_ops.rundown
  add constraint rundown_screen_cue_type_check
    check (
      screen_cue_type in (
        'NONE',
        'BUMPER_AUDIO',
        'BUMPER_NON_AUDIO',
        'PPT_MATERI',
        'QR_PRESENSI',
        'QR_PREPOST_TEST',
        'VIDEO_PROFILE'
      )
    ),
  add constraint rundown_screen_cue_notes_check
    check (screen_cue_notes is null or char_length(btrim(screen_cue_notes)) <= 300),
  add constraint rundown_max_turnaround_minutes_check
    check (max_turnaround_minutes is null or max_turnaround_minutes between 1 and 240);

-- Perbarui `event_ops.save_plan` agar menyimpan screen_cue_type, screen_cue_notes, & max_turnaround_minutes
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
  requested_cue text := upper(btrim(coalesce(nullif(p_input->>'screen_cue_type', ''), 'NONE')));
  requested_cue_notes text := nullif(btrim(coalesce(p_input->>'screen_cue_notes', '')), '');
  requested_turnaround_raw text := nullif(btrim(coalesce(p_input->>'max_turnaround_minutes', '')), '');
  requested_turnaround smallint := null;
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
      if requested_cue not in (
        'NONE', 'BUMPER_AUDIO', 'BUMPER_NON_AUDIO', 'PPT_MATERI',
        'QR_PRESENSI', 'QR_PREPOST_TEST', 'VIDEO_PROFILE'
      ) then
        raise exception 'Jenis cue layar operator LTE tidak valid.';
      end if;
      if requested_cue_notes is not null and char_length(requested_cue_notes) > 300 then
        raise exception 'Catatan cue layar maksimal 300 karakter.';
      end if;
      if requested_turnaround_raw is not null then
        if requested_turnaround_raw !~ '^[0-9]{1,3}$' then
          raise exception 'Batas durasi turnaround rotasi harus angka bulat 1 sampai 240 menit.';
        end if;
        requested_turnaround := requested_turnaround_raw::smallint;
        if requested_turnaround < 1 or requested_turnaround > 240 then
          raise exception 'Batas durasi turnaround rotasi harus antara 1 dan 240 menit.';
        end if;
      end if;

      if target is null then
        insert into event_ops.rundown (
          workspace_id, sub_event_id, title, starts_at, ends_at, station_id, note,
          division_assignments, rotation_group, screen_cue_type, screen_cue_notes, max_turnaround_minutes
        )
        values (
          p_workspace, p_event, requested_title, start_time, end_time, station,
          nullif(btrim(p_input->>'note'), ''),
          requested_assignments, requested_rotation, requested_cue, requested_cue_notes, requested_turnaround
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
            end,
            screen_cue_type = case
              when p_input ? 'screen_cue_type' then requested_cue
              else item.screen_cue_type
            end,
            screen_cue_notes = case
              when p_input ? 'screen_cue_notes' then requested_cue_notes
              else item.screen_cue_notes
            end,
            max_turnaround_minutes = case
              when p_input ? 'max_turnaround_minutes' then requested_turnaround
              else item.max_turnaround_minutes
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

-- Perbarui `public.event_hub_detail` (mempertahankan semua entitas Wave 2 + kolom Screen Cue & Turnaround)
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
        'rotation_group', item.rotation_group,
        'screen_cue_type', item.screen_cue_type,
        'screen_cue_notes', item.screen_cue_notes,
        'max_turnaround_minutes', item.max_turnaround_minutes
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
-- 6. HAK EKSEKUSI FUNGSI PRIVATE & RPC PUBLIC
-- ============================================================================

revoke all on function
  private.headcount_quota_total(jsonb),
  private.sanitize_headcount_quota(jsonb),
  private.sanitize_signoff_matrix(jsonb),
  event_ops.save_plan(uuid, uuid, text, jsonb)
  from public, anon, authenticated;

revoke all on function
  public.workspace_update_structure(uuid, text, jsonb),
  public.workspace_list_accessible(),
  public.org_milestones_list(text),
  public.org_milestone_save(jsonb),
  public.org_command_timeline(),
  public.org_performance_report(),
  public.service_requests_list(text, text, uuid, text),
  public.service_request_create(jsonb),
  public.service_request_transition(uuid, text, text, text, jsonb),
  public.ops_overview(uuid),
  public.ops_venue_save(uuid, jsonb),
  public.ops_assistance_save(uuid, jsonb),
  public.handoff_snapshot(uuid),
  public.event_hub_detail(uuid, uuid)
  from public, anon, authenticated;

grant execute on function
  public.workspace_update_structure(uuid, text, jsonb),
  public.workspace_list_accessible(),
  public.org_milestones_list(text),
  public.org_milestone_save(jsonb),
  public.org_command_timeline(),
  public.org_performance_report(),
  public.service_requests_list(text, text, uuid, text),
  public.service_request_create(jsonb),
  public.service_request_transition(uuid, text, text, text, jsonb),
  public.ops_overview(uuid),
  public.ops_venue_save(uuid, jsonb),
  public.ops_assistance_save(uuid, jsonb),
  public.handoff_snapshot(uuid),
  public.event_hub_detail(uuid, uuid)
  to authenticated;
