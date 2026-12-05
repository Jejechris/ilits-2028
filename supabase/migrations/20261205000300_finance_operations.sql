create function finance.require_position(p_workspace uuid)
returns public.organization_position
language plpgsql stable
set search_path = ''
as $$
declare
  position public.organization_position;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;
  select membership.position into position
  from public.workspace_members membership
  where membership.workspace_id = p_workspace and membership.user_id = auth.uid();
  if not found then
    raise exception 'Workspace tidak tersedia.' using errcode = '42501';
  end if;
  return position;
end;
$$;

create function finance.amount_used(p_budget finance.budgets)
returns numeric
language sql stable
set search_path = ''
as $$
  select coalesce(sum(entry.amount), 0)
  from finance.transactions entry
  where entry.workspace_id = p_budget.workspace_id
    and entry.category_id = p_budget.category_id
    and entry.status = 'APPROVED'
    and entry.day between p_budget.start_day and p_budget.end_day;
$$;

create function finance.goal_collected(p_workspace uuid, p_goal uuid)
returns numeric
language sql stable
set search_path = ''
as $$
  select coalesce(sum(amount), 0)
  from finance.transactions
  where workspace_id = p_workspace and goal_id = p_goal and status = 'APPROVED';
$$;

create function finance.submit(p_workspace uuid, p_action text, p_input jsonb)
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

    insert into finance.transactions (workspace_id, category_id, detail_id, goal_id, kind, amount, day, note, created_by)
    values (p_workspace, category.id, nullif(p_input->>'detail', '')::uuid,
      nullif(p_input->>'goal', '')::uuid, category.kind, (p_input->>'amount')::numeric,
      (p_input->>'day')::date, btrim(p_input->>'note'), auth.uid())
    returning id into result;
  end if;
  return result;
end;
$$;

create function finance.review(p_workspace uuid, p_action text, p_input jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  entry finance.transactions;
  actor uuid := auth.uid();
  reason text := nullif(btrim(p_input->>'reason'), '');
begin
  select * into entry from finance.transactions
  where workspace_id = p_workspace and id = (p_input->>'id')::uuid;
  if not found then raise exception 'Transaksi tidak tersedia.'; end if;

  if p_action = 'VOID' then
    if entry.status <> 'APPROVED' then raise exception 'Hanya transaksi disetujui yang bisa dibatalkan.'; end if;
    if reason is null then raise exception 'Alasan pembatalan wajib diisi.'; end if;
    update finance.transactions set status = 'VOID' where id = entry.id;
    return entry.id;
  end if;

  if entry.status <> 'PENDING' then raise exception 'Transaksi sudah diputuskan.'; end if;
  if p_action in ('APPROVE', 'SELF_APPROVE') and entry.goal_id is not null and exists (
    select 1 from finance.goals goal where goal.id = entry.goal_id
      and finance.goal_collected(p_workspace, goal.id) >= goal.amount
  ) then
    raise exception 'Target simpanan sudah tercapai. Tolak pengajuan ini jika setoran tidak diperlukan.';
  end if;
  case p_action
    when 'REJECT' then
      if reason is null then raise exception 'Alasan penolakan wajib diisi.'; end if;
      update finance.transactions set status = 'REJECTED' where id = entry.id;
    when 'APPROVE' then
      if entry.created_by = actor then raise exception 'Gunakan pemeriksa admin lain.'; end if;
      update finance.transactions set status = 'APPROVED', approved_by = actor, approved_at = statement_timestamp()
      where id = entry.id;
    when 'SELF_APPROVE' then
      if entry.created_by <> actor or statement_timestamp() < entry.created_at + interval '24 hours' then
        raise exception 'Persetujuan sendiri hanya berlaku untuk pengajuan sendiri setelah 24 jam.';
      end if;
      if reason is null then raise exception 'Alasan persetujuan sendiri wajib diisi.'; end if;
      update finance.transactions set status = 'APPROVED', approved_by = actor,
        approved_at = statement_timestamp(), self_approved = true
      where id = entry.id;
    else raise exception 'Aksi pemeriksaan tidak dikenal.';
  end case;
  return entry.id;
end;
$$;

create function finance.manage(p_workspace uuid, p_action text, p_input jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  result uuid;
  category finance.categories;
  source_budget finance.budgets;
  destination_budget finance.budgets;
  requested_amount finance.money_amount := (p_input->>'amount')::numeric;
  members uuid[];
begin
  case p_action
    when 'CATEGORY_CREATE' then
      insert into finance.categories (workspace_id, name, kind)
      values (p_workspace, btrim(p_input->>'name'), (p_input->>'kind')::finance.entry_kind)
      returning id into result;
    when 'DETAIL_CREATE' then
      insert into finance.category_details (category_id, name)
      select id, btrim(p_input->>'name') from finance.categories
      where workspace_id = p_workspace and id = (p_input->>'category')::uuid and archived_at is null
      returning id into result;
      if not found then raise exception 'Kategori tidak tersedia.'; end if;
    when 'CATEGORY_RENAME' then
      update finance.categories set name = btrim(p_input->>'name')
      where workspace_id = p_workspace and id = (p_input->>'id')::uuid
      returning id into result;
      if not found then raise exception 'Kategori tidak tersedia.'; end if;
    when 'CATEGORY_ARCHIVE' then
      update finance.categories set archived_at = statement_timestamp()
      where workspace_id = p_workspace and id = (p_input->>'id')::uuid and archived_at is null
      returning id into result;
      if not found then raise exception 'Kategori aktif tidak tersedia.'; end if;
    when 'DETAIL_RENAME' then
      update finance.category_details detail set name = btrim(p_input->>'name')
      from finance.categories parent
      where detail.category_id = parent.id and parent.workspace_id = p_workspace and detail.id = (p_input->>'id')::uuid
      returning detail.id into result;
      if not found then raise exception 'Subkategori tidak tersedia.'; end if;
    when 'DETAIL_ARCHIVE' then
      update finance.category_details detail set archived_at = statement_timestamp()
      from finance.categories parent
      where detail.category_id = parent.id and parent.workspace_id = p_workspace
        and detail.id = (p_input->>'id')::uuid and detail.archived_at is null
      returning detail.id into result;
      if not found then raise exception 'Subkategori aktif tidak tersedia.'; end if;
    when 'BUDGET_CREATE' then
      select * into category from finance.categories
      where workspace_id = p_workspace and id = (p_input->>'category')::uuid and archived_at is null;
      if not found then raise exception 'Kategori tidak tersedia.'; end if;
      if exists (select 1 from finance.budgets budget
        where budget.workspace_id = p_workspace and budget.category_id = category.id and budget.archived_at is null
          and budget.start_day <= (p_input->>'end')::date and budget.end_day >= (p_input->>'start')::date) then
        raise exception 'Periode anggaran kategori ini tumpang tindih.';
      end if;
      insert into finance.budgets (workspace_id, category_id, kind, name, start_day, end_day, amount)
      values (p_workspace, category.id, category.kind, btrim(p_input->>'name'),
        (p_input->>'start')::date, (p_input->>'end')::date, requested_amount)
      returning id into result;
    when 'BUDGET_UPDATE' then
      select * into source_budget from finance.budgets
      where workspace_id = p_workspace and id = (p_input->>'id')::uuid and archived_at is null;
      if not found then raise exception 'Anggaran aktif tidak tersedia.'; end if;
      if requested_amount < finance.amount_used(source_budget) then
        raise exception 'Limit baru tidak dapat menutup realisasi anggaran.';
      end if;
      update finance.budgets set name = btrim(p_input->>'name'), amount = requested_amount
      where id = source_budget.id returning id into result;
    when 'BUDGET_ARCHIVE' then
      update finance.budgets set archived_at = statement_timestamp()
      where workspace_id = p_workspace and id = (p_input->>'id')::uuid and archived_at is null
      returning id into result;
      if not found then raise exception 'Anggaran aktif tidak tersedia.'; end if;
    when 'BUDGET_TRANSFER' then
      select * into source_budget from finance.budgets
      where workspace_id = p_workspace and id = (p_input->>'source')::uuid and archived_at is null;
      select * into destination_budget from finance.budgets
      where workspace_id = p_workspace and id = (p_input->>'destination')::uuid and archived_at is null;
      if source_budget.id is null or destination_budget.id is null or source_budget.id = destination_budget.id then
        raise exception 'Pilih dua anggaran berbeda dalam workspace ini.';
      end if;
      if source_budget.amount - requested_amount <= 0 or source_budget.amount - requested_amount < finance.amount_used(source_budget) then
        raise exception 'Limit sumber setelah transfer tidak dapat menutup realisasi atau akan menjadi nol.';
      end if;
      update finance.budgets set amount = amount - requested_amount where id = source_budget.id;
      update finance.budgets set amount = amount + requested_amount where id = destination_budget.id;
      result := source_budget.id;
    when 'GOAL_CREATE' then
      insert into finance.goals (workspace_id, name, amount, target_day)
      values (p_workspace, btrim(p_input->>'name'), requested_amount, nullif(p_input->>'target_day', '')::date)
      returning id into result;
    when 'DUES_CREATE' then
      select * into category from finance.categories
      where workspace_id = p_workspace and id = (p_input->>'category')::uuid and archived_at is null and kind = 'INCOME';
      if not found then raise exception 'Kategori pemasukan tidak tersedia.'; end if;
      members := array(select distinct value::uuid from jsonb_array_elements_text(p_input->'members'));
      if cardinality(members) = 0 or exists (
        select 1 from unnest(members) requested(user_id)
        where not exists (select 1 from public.workspace_members membership
          where membership.workspace_id = p_workspace and membership.user_id = requested.user_id)
      ) then
        raise exception 'Pilih peserta yang terdaftar di workspace ini.';
      end if;
      insert into finance.dues (workspace_id, category_id, name, amount, due_day)
      values (p_workspace, category.id, btrim(p_input->>'name'), requested_amount, nullif(p_input->>'due_day', '')::date)
      returning id into result;
      insert into finance.dues_shares (dues_id, member_id)
      select result, user_id from unnest(members) requested(user_id);
    else raise exception 'Aksi pengelolaan tidak dikenal.';
  end case;
  return result;
end;
$$;

create function public.finance_write(p_workspace uuid, p_action text, p_input jsonb, p_request uuid)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_position public.organization_position;
  actor uuid := auth.uid();
  receipt finance.requests;
  result uuid;
  audit_data jsonb := '{}'::jsonb;
  audit_reason text;
begin
  if p_request is null or p_action is null or p_input is null
    or jsonb_typeof(p_input) <> 'object' or octet_length(p_input::text) > 65536 then
    raise exception 'Permintaan tidak valid.';
  end if;

  actor_position := finance.require_position(p_workspace);
  if actor_position = 'STAFF' or (actor_position = 'STAFF_AHLI' and p_action <> 'TRANSACTION_SUBMIT') then
    raise exception 'Anda tidak memiliki izin untuk aksi ini.' using errcode = '42501';
  end if;

  -- Serialisasi seluruh mutasi keuangan di workspace yang sama, termasuk perubahan realisasi.
  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text, 2028));
  perform 1 from public.workspace_members membership
  where membership.workspace_id = p_workspace and membership.user_id = actor and membership.position = actor_position
  for share;
  if not found then raise exception 'Keanggotaan telah berubah.' using errcode = '42501'; end if;

  select * into receipt from finance.requests
  where workspace_id = p_workspace and actor_id = actor and request_id = p_request;
  if found then
    if receipt.action <> p_action or receipt.input <> p_input then
      raise exception 'Permintaan dengan ID ini sudah dipakai.';
    end if;
    return receipt.result;
  end if;

  case
    when p_action in ('TRANSACTION_SUBMIT', 'DUES_PAYMENT') then
      result := finance.submit(p_workspace, p_action, p_input);
    when p_action in ('APPROVE', 'REJECT', 'SELF_APPROVE', 'VOID') then
      result := finance.review(p_workspace, p_action, p_input);
      audit_reason := nullif(btrim(p_input->>'reason'), '');
    else
      result := finance.manage(p_workspace, p_action, p_input);
      audit_data := p_input;
  end case;

  insert into finance.audit (workspace_id, entity_id, action, actor_id, reason, self_approved, metadata)
  values (p_workspace, result, p_action, actor, audit_reason, p_action = 'SELF_APPROVE', audit_data);
  insert into finance.requests (workspace_id, actor_id, request_id, action, input, result)
  values (p_workspace, actor, p_request, p_action, p_input, result);
  return result;
end;
$$;

revoke execute on function public.finance_write(uuid, text, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.finance_write(uuid, text, jsonb, uuid) to authenticated;
