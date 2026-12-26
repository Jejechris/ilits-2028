-- Tier 1 Live Upgrades:
-- 1) Tautan bukti nota Google Drive opsional pada transaksi keuangan (tanpa menduplikasi file).
-- 2) Dukungan penetapan/ubah tanggal acara sub-event (EVENT_DATE_SET) di Event Hub.
-- 3) Peningkatan validasi & opsi hapus pada VIP / VVIP & Speaker Live Tracker.

alter table finance.transactions
  add column if not exists receipt_url text;

alter table finance.transactions
  drop constraint if exists transactions_receipt_url_check,
  add constraint transactions_receipt_url_check
    check (
      receipt_url is null
      or (
        char_length(receipt_url) <= 500
        and receipt_url ~ '^https://(drive\.google\.com|docs\.google\.com)/'
      )
    );

create or replace function finance.submit(p_workspace uuid, p_action text, p_input jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  result uuid;
  due finance.dues;
  category finance.categories;
  member uuid;
  goal finance.goals;
  receipt_link text := nullif(btrim(coalesce(p_input->>'receipt_url', '')), '');
begin
  if p_action = 'DUES_PAYMENT' then
    select * into due from finance.dues
    where workspace_id = p_workspace and id = (p_input->>'dues')::uuid;
    if not found then raise exception 'Iuran tidak tersedia.'; end if;

    member := (p_input->>'member')::uuid;
    if not exists (select 1 from finance.dues_shares where dues_id = due.id and member_id = member) then
      raise exception 'Tagihan peserta tidak tersedia.';
    end if;
    if exists (select 1 from finance.transactions
      where dues_id = due.id and member_id = member and status in ('PENDING', 'APPROVED')) then
      raise exception 'Pembayaran iuran sudah tercatat atau masih menunggu persetujuan.';
    end if;

    insert into finance.transactions (workspace_id, category_id, dues_id, member_id, kind, amount, day, note, created_by)
    values (p_workspace, due.category_id, due.id, member, 'INCOME', due.amount,
      (p_input->>'day')::date, 'Pembayaran iuran: ' || due.name, auth.uid())
    returning id into result;
  else
    select * into category from finance.categories
    where workspace_id = p_workspace and id = (p_input->>'category')::uuid and archived_at is null;
    if not found then raise exception 'Kategori tidak tersedia.'; end if;
    if nullif(p_input->>'detail', '') is not null and not exists (
      select 1 from finance.category_details
      where category_id = category.id and id = (p_input->>'detail')::uuid and archived_at is null
    ) then
      raise exception 'Subkategori tidak tersedia.';
    end if;
    if nullif(p_input->>'goal', '') is not null then
      select * into goal from finance.goals where workspace_id = p_workspace and id = (p_input->>'goal')::uuid;
      if not found or category.kind <> 'SETORAN' then raise exception 'Target simpanan tidak tersedia.'; end if;
      if finance.goal_collected(p_workspace, goal.id) >= goal.amount then raise exception 'Target simpanan sudah tercapai.'; end if;
    end if;
    if receipt_link is not null and (
      char_length(receipt_link) > 500
      or receipt_link !~ '^https://(drive\.google\.com|docs\.google\.com)/'
    ) then
      raise exception 'Tautan bukti nota harus menggunakan domain drive.google.com atau docs.google.com.';
    end if;

    insert into finance.transactions (
      workspace_id, category_id, detail_id, goal_id, kind, amount, day, note, receipt_url, created_by
    )
    values (
      p_workspace, category.id, nullif(p_input->>'detail', '')::uuid,
      nullif(p_input->>'goal', '')::uuid, category.kind, (p_input->>'amount')::numeric,
      (p_input->>'day')::date, btrim(p_input->>'note'), receipt_link, auth.uid()
    )
    returning id into result;
  end if;
  return result;
end;
$$;

create or replace function public.finance_detail(p_workspace uuid, p_page integer default 0)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_position public.organization_position := finance.require_position(p_workspace);
  page_offset integer := least(greatest(coalesce(p_page, 0), 0), 100000) * 25;
begin
  if actor_position = 'STAFF' then
    raise exception 'Detail kas tidak tersedia untuk jabatan ini.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'status_counts', (
      select coalesce(jsonb_object_agg(bucket.status, bucket.total), '{}')
      from (
        select status, count(*) as total from finance.transactions where workspace_id = p_workspace group by status
      ) bucket
    ),
    'above_average', (
      select coalesce(jsonb_agg(to_jsonb(expense) order by expense.day desc, expense.id desc), '[]')
      from (
        select id, day, note, trim_scale(amount)::text as amount from finance.transactions
        where workspace_id = p_workspace and status = 'APPROVED' and kind = 'EXPENSE'
          and amount > (select avg(amount) from finance.transactions
            where workspace_id = p_workspace and status = 'APPROVED' and kind = 'EXPENSE')
        order by day desc, id desc limit 10
      ) expense
    ),
    'monthly', (
      select coalesce(jsonb_agg(to_jsonb(month_totals) order by month_totals.month desc), '[]')
      from (
        select to_char(entry.day, 'YYYY-MM') as month,
          trim_scale(coalesce(sum(entry.amount) filter (where entry.kind = 'INCOME'), 0))::text as income,
          trim_scale(coalesce(sum(entry.amount) filter (where entry.kind in ('EXPENSE', 'SETORAN')), 0))::text as outgoing,
          trim_scale(sum(case when entry.kind = 'INCOME' then entry.amount else -entry.amount end))::text as balance
        from finance.transactions entry
        where entry.workspace_id = p_workspace and entry.status = 'APPROVED'
        group by to_char(entry.day, 'YYYY-MM')
      ) month_totals
    ),
    'transactions', (
      select coalesce(jsonb_agg(to_jsonb(page_row) order by page_row.day desc, page_row.created_at desc, page_row.id desc), '[]')
      from (
        select entry.id, entry.day, entry.created_at, entry.created_by, entry.status, entry.kind,
          trim_scale(entry.amount)::text as amount, entry.note, entry.receipt_url,
          category.name as category, detail.name as category_detail,
          split_part(creator.email, '@', 1) as maker, entry.self_approved,
          coalesce((
            select jsonb_agg(jsonb_build_object(
              'action', audit.action, 'at', audit.at, 'actor', split_part(account.email, '@', 1),
              'reason', audit.reason, 'self_approved', audit.self_approved
            ) order by audit.id)
            from finance.audit audit
            join auth.users account on account.id = audit.actor_id
            where audit.entity_id = entry.id and audit.workspace_id = p_workspace
          ), '[]') as audit
        from finance.transactions entry
        join finance.categories category on category.id = entry.category_id
        join auth.users creator on creator.id = entry.created_by
        left join finance.category_details detail on detail.id = entry.detail_id
        where entry.workspace_id = p_workspace
        order by entry.day desc, entry.created_at desc, entry.id desc
        limit 25 offset page_offset
      ) page_row
    ),
    'has_next', exists (
      select 1 from finance.transactions where workspace_id = p_workspace offset page_offset + 25 limit 1
    ),
    'categories', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', category.id, 'name', category.name, 'kind', category.kind, 'archived', category.archived_at is not null,
        'approved_total', trim_scale(coalesce((
          select sum(entry.amount) from finance.transactions entry
          where entry.workspace_id = p_workspace and entry.category_id = category.id and entry.status = 'APPROVED'
        ), 0))::text,
        'details', coalesce((select jsonb_agg(jsonb_build_object(
          'id', detail.id, 'name', detail.name, 'archived', detail.archived_at is not null) order by detail.name)
          from finance.category_details detail where detail.category_id = category.id), '[]')
      ) order by category.name), '[]')
      from finance.categories category where category.workspace_id = p_workspace
    ),
    'budgets', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', budget.id, 'name', budget.name, 'category', category.name, 'archived', budget.archived_at is not null,
        'start_day', budget.start_day, 'end_day', budget.end_day,
        'amount', trim_scale(budget.amount)::text, 'realized', trim_scale(finance.amount_used(budget))::text
      ) order by budget.start_day desc, budget.name), '[]')
      from finance.budgets budget join finance.categories category on category.id = budget.category_id
      where budget.workspace_id = p_workspace
    ),
    'goals', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', goal.id, 'name', goal.name, 'amount', trim_scale(goal.amount)::text, 'target_day', goal.target_day,
        'collected', trim_scale(totals.collected)::text, 'completed', totals.collected >= goal.amount
      ) order by goal.name), '[]')
      from finance.goals goal
      cross join lateral (select finance.goal_collected(p_workspace, goal.id) as collected) totals
      where goal.workspace_id = p_workspace
    ),
    'dues', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', due.id, 'name', due.name, 'amount', trim_scale(due.amount)::text, 'due_day', due.due_day,
        'paid', totals.paid, 'participants', totals.participants, 'shares', totals.shares,
        'overdue', coalesce(due.due_day < (statement_timestamp() at time zone 'Asia/Jakarta')::date, false)
          and totals.paid < totals.participants
      ) order by due.name), '[]')
      from finance.dues due
      cross join lateral (
        select count(*) as participants, count(*) filter (where payment.status = 'APPROVED') as paid,
          coalesce(jsonb_agg(jsonb_build_object(
            'member', share.member_id, 'label', split_part(account.email, '@', 1),
            'status', coalesce(payment.status::text, 'BELUM')
          ) order by account.email), '[]') as shares
        from finance.dues_shares share
        join auth.users account on account.id = share.member_id
        left join finance.transactions payment
          on payment.dues_id = share.dues_id and payment.member_id = share.member_id
          and payment.status in ('PENDING', 'APPROVED')
        where share.dues_id = due.id
      ) totals
      where due.workspace_id = p_workspace
    ),
    'members', case when actor_position in ('KADIV', 'WAKADIV') then (
      select coalesce(jsonb_agg(jsonb_build_object('id', membership.user_id, 'label', split_part(account.email, '@', 1))
        order by account.email), '[]')
      from public.workspace_members membership join auth.users account on account.id = membership.user_id
      where membership.workspace_id = p_workspace
    ) else '[]'::jsonb end
  );
end;
$$;

create or replace function event_ops.save_plan(p_workspace uuid, p_event uuid, p_command text, p_input jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  target uuid := nullif(p_input->>'id', '')::uuid;
  station uuid := nullif(p_input->>'station', '')::uuid;
  requested_owner uuid := nullif(p_input->>'owner', '')::uuid;
  edited uuid;
  requested_title text := btrim(p_input->>'title');
  requested_date text := nullif(btrim(coalesce(p_input->>'event_date', '')), '');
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
      if target is null then
        insert into event_ops.rundown (workspace_id, sub_event_id, title, starts_at, ends_at, station_id, note)
        values (p_workspace, p_event, requested_title, start_time, end_time, station, nullif(btrim(p_input->>'note'), ''))
        returning id into edited;
      else
        update event_ops.rundown item set title = requested_title, starts_at = start_time, ends_at = end_time,
          station_id = station, note = nullif(btrim(p_input->>'note'), '')
        where item.workspace_id = p_workspace and item.sub_event_id = p_event and item.id = target returning id into edited;
      end if;
    when 'TASK_SAVE' then
      if not exists (
        select 1 from public.workspace_members member
        join auth.users account on account.id = member.user_id
        where member.workspace_id = p_workspace and member.user_id = requested_owner
          and account.email_confirmed_at is not null and private.is_its_email(account.email)
          and (member.position in ('KADIV', 'WAKADIV', 'STAFF_AHLI') or member.sub_event_id = p_event)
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

create or replace function public.vip_save(p_workspace uuid, p_sub_event uuid, p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_position public.organization_position := event_ops.require_scope(p_workspace, p_sub_event);
  target uuid := nullif(p_input->>'id', '')::uuid;
  action text := coalesce(nullif(p_input->>'action', ''), 'SAVE');
  next_status text := coalesce(nullif(p_input->>'status', ''), 'NOT_ARRIVED');
  vip_name text := btrim(coalesce(p_input->>'name', ''));
  vip_role text := btrim(coalesce(p_input->>'role', ''));
  saved_id uuid;
begin
  if action = 'DELETE' then
    if actor_position not in ('KADIV', 'WAKADIV') then
      raise exception 'Hanya Kadiv atau Wakadiv yang dapat menghapus tamu VIP.' using errcode = '42501';
    end if;
    if target is null then
      raise exception 'ID tamu VIP wajib diisi.';
    end if;
    delete from event_ops.vip_trackers
    where workspace_id = p_workspace and sub_event_id = p_sub_event and id = target
    returning id into saved_id;
    if saved_id is null then
      raise exception 'Data VIP tidak ditemukan di sub-event ini.';
    end if;
    return saved_id;
  end if;

  if next_status not in ('NOT_ARRIVED', 'OTW', 'HOLDING_ROOM', 'BACKSTAGE', 'ON_STAGE', 'DONE') then
    raise exception 'Status VIP tidak valid.';
  end if;

  if target is null then
    if actor_position not in ('KADIV', 'WAKADIV') then
      raise exception 'Hanya Kadiv atau Wakadiv yang dapat menambah tamu VIP.' using errcode = '42501';
    end if;
    if char_length(vip_name) not between 1 and 120 then
      raise exception 'Nama tamu VIP harus antara 1 dan 120 karakter.';
    end if;
    if char_length(vip_role) not between 1 and 120 then
      raise exception 'Jabatan atau peran tamu VIP harus antara 1 dan 120 karakter.';
    end if;
    insert into event_ops.vip_trackers (workspace_id, sub_event_id, name, role, lo_name, location, status, updated_by, updated_at)
    values (
      p_workspace,
      p_sub_event,
      vip_name,
      vip_role,
      nullif(btrim(coalesce(p_input->>'lo_name', '')), ''),
      nullif(btrim(coalesce(p_input->>'location', '')), ''),
      next_status::event_ops.vip_status,
      auth.uid(),
      statement_timestamp()
    )
    returning id into saved_id;
  else
    update event_ops.vip_trackers
    set status = next_status::event_ops.vip_status,
        location = case
          when p_input ? 'location' then nullif(btrim(coalesce(p_input->>'location', '')), '')
          else location
        end,
        lo_name = case
          when p_input ? 'lo_name' then nullif(btrim(coalesce(p_input->>'lo_name', '')), '')
          else lo_name
        end,
        updated_by = auth.uid(),
        updated_at = statement_timestamp()
    where workspace_id = p_workspace and sub_event_id = p_sub_event and id = target
    returning id into saved_id;
    if saved_id is null then
      raise exception 'Data VIP tidak ditemukan di sub-event ini.';
    end if;
  end if;

  return saved_id;
end;
$$;

revoke execute on function public.finance_detail(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.finance_detail(uuid, integer) to authenticated;

revoke execute on function public.vip_save(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.vip_save(uuid, uuid, jsonb) to authenticated;
