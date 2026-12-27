-- ============================================================================
-- Migrasi 19: Penutupan 3 Selisih Kecil Tier 1-2
-- 1. Tautan opsional ops_core.sponsor_deliverables.transaction_id -> finance.transactions
--    (dengan index FK non-partial & tetap menjaga isolasi nominal kas bagi STAFF).
-- 2. RPC public.workspace_executive_overview() untuk agregasi lintas workspace
--    (saldo, pending approval kas & progres, serta kesiapan pos/tugas) tanpa N+1.
-- ============================================================================

alter table ops_core.sponsor_deliverables
  add column if not exists transaction_id uuid references finance.transactions(id) on delete set null;

create index if not exists ops_sponsors_transaction_id_idx
  on ops_core.sponsor_deliverables (transaction_id);

-- ============================================================================
-- 1. Perbarui ops_overview agar memuat tautan pemasukan kas & daftar pilihan
--    pemasukan (khusus role yang memiliki akses finance.read: KADIV/WAKADIV/STAFF_AHLI).
-- ============================================================================

create or replace function public.ops_overview(p_workspace uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_row record;
  can_read_finance boolean;
begin
  select * into actor_row from ops_core.require_member(p_workspace);
  can_read_finance := actor_row.actor_position in ('KADIV', 'WAKADIV', 'STAFF_AHLI');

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
          can_read_finance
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
      left join finance.transactions tx on tx.id = s.transaction_id and tx.workspace_id = s.workspace_id
      left join auth.users account on account.id = s.updated_by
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
          can_read_finance
          or e.id = actor_row.actor_sub_event
        )
    ), '[]'::jsonb)
  );
end;
$$;

-- ============================================================================
-- 2. Perbarui ops_save agar memvalidasi & menyimpan transaction_id pada SPONSOR
-- ============================================================================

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
  s_tx_id uuid;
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
        s_proof, s_note, s_tx_id, auth.uid(), statement_timestamp()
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
          transaction_id = s_tx_id,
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
-- 3. Perbarui handoff_snapshot agar ikut mencantumkan tautan kas sponsor
-- ============================================================================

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
-- 4. RPC Ringkasan Eksekutif Lintas Workspace (/workspace) tanpa query N+1
-- ============================================================================

create or replace function public.workspace_executive_overview()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'workspace_id', m.workspace_id,
      'balance', trim_scale(coalesce((
        select sum(case when t.kind = 'INCOME' then t.amount else -t.amount end)
        from finance.transactions t
        where t.workspace_id = m.workspace_id and t.status = 'APPROVED'
      ), 0))::text,
      'pending_finance_count', case
        when m.position in ('KADIV', 'WAKADIV', 'STAFF_AHLI') then (
          select count(*)::integer
          from finance.transactions t
          where t.workspace_id = m.workspace_id and t.status = 'PENDING'
        )
        else 0
      end,
      'pending_progress_count', (
        select count(*)::integer
        from event_ops.progress_updates pu
        where pu.workspace_id = m.workspace_id
          and pu.status = 'PENDING'
          and (m.position in ('KADIV', 'WAKADIV', 'STAFF_AHLI') or pu.sub_event_id = m.sub_event_id)
      ),
      'stations_total', (
        select count(*)::integer
        from event_ops.stations st
        where st.workspace_id = m.workspace_id
          and (m.position in ('KADIV', 'WAKADIV', 'STAFF_AHLI') or st.sub_event_id = m.sub_event_id)
      ),
      'stations_ready', (
        select count(*)::integer
        from event_ops.stations st
        where st.workspace_id = m.workspace_id
          and st.ready
          and (m.position in ('KADIV', 'WAKADIV', 'STAFF_AHLI') or st.sub_event_id = m.sub_event_id)
      ),
      'tasks_total', (
        select count(*)::integer
        from event_ops.tasks tk
        where tk.workspace_id = m.workspace_id
          and (m.position in ('KADIV', 'WAKADIV', 'STAFF_AHLI') or tk.sub_event_id = m.sub_event_id)
      ),
      'tasks_avg_progress', coalesce((
        select round(avg(tk.progress))::integer
        from event_ops.tasks tk
        where tk.workspace_id = m.workspace_id
          and (m.position in ('KADIV', 'WAKADIV', 'STAFF_AHLI') or tk.sub_event_id = m.sub_event_id)
      ), 0)
    ) order by m.workspace_id)
    from public.workspace_members m
    where m.user_id = auth.uid()
      and m.workspace_kind = 'ORGANISASI'
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.workspace_executive_overview() from public, anon, authenticated, service_role;
grant execute on function public.workspace_executive_overview() to authenticated;
