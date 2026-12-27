-- ============================================================================
-- Migrasi 21: Hierarki 8 Jabatan Organisasi ILITS 2028 & Batas Ketat Keuangan
--
-- Urutan jabatan (tinggi -> rendah):
--   ADMIN  : PO (Project Officer) -> BPH -> KADIV -> WAKADIV
--   MEMBER : KASUBDIV -> WAKASUBDIV -> STAFF_AHLI -> STAFF (1 sub-event)
--
-- Batas ketat:
--   1. Keuangan & Arus Cash Flow (termasuk finance_summary, finance_detail,
--      finance_write, nominal kas sponsor, dan Paket Estafet 2029) HANYA untuk
--      PO, BPH, KADIV, WAKADIV, KASUBDIV, WAKASUBDIV (+ OWNER pada PERSONAL).
--      STAFF_AHLI dan STAFF biasa DIBLOKIR TOTAL dari seluruh data keuangan.
--   2. Hierarki kelola anggota/roster:
--      - PO          : dapat mengelola PO s.d. STAFF
--      - BPH         : dapat mengelola KADIV ke bawah (tidak bisa sentuh PO/BPH)
--      - KADIV/WAKADIV: dapat mengelola KASUBDIV ke bawah (tidak bisa sentuh PO/BPH/KADIV/WAKADIV)
--   3. Event Hub: PO s.d. WAKASUBDIV dapat mengelola pos, rundown, tugas,
--      meninjau progres, dan menambah/menghapus VIP. STAFF_AHLI & STAFF dapat
--      mengajukan progres & memperbarui lokasi/status VIP.
-- ============================================================================

-- 1. Helper otorisasi terpusat di skema private
create or replace function private.is_org_admin_position(p public.organization_position)
returns boolean
language sql immutable strict
set search_path = ''
as $$
  select p in ('PO', 'BPH', 'KADIV', 'WAKADIV');
$$;

create or replace function private.can_manage_position(
  actor public.organization_position,
  target public.organization_position
)
returns boolean
language sql immutable strict
set search_path = ''
as $$
  select case
    when target = 'OWNER' then false
    when actor = 'PO' then true
    when actor = 'BPH' then target in ('KADIV', 'WAKADIV', 'KASUBDIV', 'WAKASUBDIV', 'STAFF_AHLI', 'STAFF')
    when actor in ('KADIV', 'WAKADIV') then target in ('KASUBDIV', 'WAKASUBDIV', 'STAFF_AHLI', 'STAFF')
    else false
  end;
$$;

create or replace function private.can_access_finance(p public.organization_position)
returns boolean
language sql immutable strict
set search_path = ''
as $$
  select p in ('PO', 'BPH', 'KADIV', 'WAKADIV', 'KASUBDIV', 'WAKASUBDIV', 'OWNER');
$$;

create or replace function private.can_manage_event(p public.organization_position)
returns boolean
language sql immutable strict
set search_path = ''
as $$
  select p in ('PO', 'BPH', 'KADIV', 'WAKADIV', 'KASUBDIV', 'WAKASUBDIV');
$$;

create or replace function private.has_full_event_scope(p public.organization_position)
returns boolean
language sql immutable strict
set search_path = ''
as $$
  select p in ('PO', 'BPH', 'KADIV', 'WAKADIV', 'KASUBDIV', 'WAKASUBDIV', 'STAFF_AHLI');
$$;

create or replace function private.org_admin_position(p_workspace uuid)
returns public.organization_position
language plpgsql stable
set search_path = ''
as $$
declare
  actor_pos public.organization_position;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  select m.position into actor_pos
  from public.workspace_members m
  where m.workspace_id = p_workspace
    and m.user_id = auth.uid()
    and m.workspace_kind = 'ORGANISASI'
    and m.role = 'ADMIN';

  if not found then
    raise exception 'Hanya admin workspace organisasi yang dapat melakukan aksi ini.' using errcode = '42501';
  end if;

  return actor_pos;
end;
$$;

revoke all on function
  private.is_org_admin_position(public.organization_position),
  private.can_manage_position(public.organization_position, public.organization_position),
  private.can_access_finance(public.organization_position),
  private.can_manage_event(public.organization_position),
  private.has_full_event_scope(public.organization_position),
  private.org_admin_position(uuid)
  from public, anon, authenticated;

-- 2. Perbarui constraint jabatan pada public.workspace_members
alter table public.workspace_members
  drop constraint if exists workspace_members_position_check;

alter table public.workspace_members
  add constraint workspace_members_position_check check (
    (workspace_kind = 'PERSONAL' and role = 'ADMIN' and position = 'OWNER')
    or (
      workspace_kind = 'ORGANISASI'
      and (
        (role = 'ADMIN' and position in ('PO', 'BPH', 'KADIV', 'WAKADIV'))
        or (role = 'MEMBER' and position in ('KASUBDIV', 'WAKASUBDIV', 'STAFF_AHLI', 'STAFF'))
      )
    )
  );

-- 3. Perbarui RLS baca public.event_sub_events agar PO/BPH/KASUBDIV/WAKASUBDIV/STAFF_AHLI melihat semua sub-event
drop policy if exists event_sub_events_read_assigned on public.event_sub_events;
create policy event_sub_events_read_assigned on public.event_sub_events
for select to authenticated
using (
  exists (
    select 1
    from public.workspace_members membership
    where membership.workspace_id = event_sub_events.workspace_id
      and membership.user_id = (select auth.uid())
      and (
        membership.position in ('PO', 'BPH', 'KADIV', 'WAKADIV', 'KASUBDIV', 'WAKASUBDIV', 'STAFF_AHLI')
        or membership.sub_event_id = event_sub_events.id
      )
  )
);

-- 4. Bootstrap organisasi mengangkat pendiri sebagai PO (Project Officer)
create or replace function private.bootstrap_organization(p_name text, p_email text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  lead uuid := private.verified_account(p_email);
  workspace uuid;
begin
  insert into public.workspaces (name, kind) values (btrim(p_name), 'ORGANISASI') returning id into workspace;
  insert into public.workspace_members (workspace_id, user_id, role, position) values (workspace, lead, 'ADMIN', 'PO');
  insert into private.workspace_audit (workspace_id, subject_id, action)
  values (workspace, lead, 'ORGANIZATION_CREATE');
  return workspace;
end;
$$;

-- 5. Kelola anggota & Pre-Approved Roster dengan hierarki bertingkat
create or replace function public.workspace_roster(p_workspace uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform private.require_org_admin(p_workspace);
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', membership.user_id, 'email', account.email, 'role', membership.role,
      'position', membership.position, 'sub_event_id', membership.sub_event_id,
      'verified', account.email_confirmed_at is not null and coalesce(private.is_its_email(account.email), false)
    ) order by
      case membership.position
        when 'PO' then 1
        when 'BPH' then 2
        when 'KADIV' then 3
        when 'WAKADIV' then 4
        when 'KASUBDIV' then 5
        when 'WAKASUBDIV' then 6
        when 'STAFF_AHLI' then 7
        when 'STAFF' then 8
        else 9
      end,
      account.email
    ), '[]')
    from public.workspace_members membership
    join auth.users account on account.id = membership.user_id
    where membership.workspace_id = p_workspace
  );
end;
$$;

create or replace function private.claim_invites_for_user(p_user_id uuid, p_email text)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  clean_email text := lower(btrim(coalesce(p_email, '')));
  inv record;
  next_role public.workspace_role;
  claimed_count integer := 0;
begin
  if p_user_id is null or not private.is_its_email(clean_email) then
    return 0;
  end if;

  insert into public.profiles (id) values (p_user_id) on conflict (id) do nothing;

  for inv in
    select i.id, i.workspace_id, i.position, i.sub_event_id
    from private.workspace_invites i
    where i.email = clean_email and i.claimed_at is null
    order by i.workspace_id, i.created_at, i.id
  loop
    perform pg_advisory_xact_lock(hashtextextended(inv.workspace_id::text, 2028));

    if not exists (
      select 1 from private.workspace_invites
      where id = inv.id and claimed_at is null
    ) then
      continue;
    end if;

    next_role := case when private.is_org_admin_position(inv.position) then 'ADMIN' else 'MEMBER' end;

    insert into public.workspace_members (workspace_id, user_id, role, position, sub_event_id)
    values (inv.workspace_id, p_user_id, next_role, inv.position, inv.sub_event_id)
    on conflict (workspace_id, user_id) do nothing;

    update private.workspace_invites
    set claimed_at = statement_timestamp(), claimed_by = p_user_id
    where id = inv.id and claimed_at is null;

    insert into private.workspace_audit (workspace_id, actor_id, subject_id, action, changes)
    values (
      inv.workspace_id,
      p_user_id,
      p_user_id,
      'INVITE_CLAIM',
      jsonb_build_object('position', inv.position, 'sub_event_id', inv.sub_event_id)
    );

    claimed_count := claimed_count + 1;
  end loop;

  return claimed_count;
end;
$$;

create or replace function public.workspace_member_write(
  p_workspace uuid,
  p_member uuid,
  p_email text,
  p_position public.organization_position,
  p_sub_event uuid,
  p_remove boolean
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_pos public.organization_position;
  current_member public.workspace_members;
  subject uuid;
  next_role public.workspace_role;
begin
  perform private.org_admin_position(p_workspace);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text, 2028));
  actor_pos := private.org_admin_position(p_workspace);

  if p_remove is null or (p_member is null and p_remove) or (p_member is null and nullif(btrim(p_email), '') is null) then
    raise exception 'Pilih anggota atau masukkan email ITS.';
  end if;

  if p_member is null then
    subject := private.verified_account(p_email);
  else
    subject := p_member;
  end if;

  select * into current_member from public.workspace_members
  where workspace_id = p_workspace and user_id = subject;
  if p_member is not null and not found then raise exception 'Anggota tidak ditemukan di workspace ini.'; end if;
  if p_member is null and current_member.user_id is not null then raise exception 'Akun sudah menjadi anggota workspace.'; end if;

  if current_member.user_id is not null and not private.can_manage_position(actor_pos, current_member.position) then
    raise exception 'Anda tidak memiliki wewenang untuk mengubah atau menghapus jabatan ini.' using errcode = '42501';
  end if;

  if not p_remove then
    if p_position is null or p_position = 'OWNER' then raise exception 'Pilih jabatan organisasi.'; end if;
    if not private.can_manage_position(actor_pos, p_position) then
      raise exception 'Anda tidak memiliki wewenang untuk menetapkan jabatan tersebut.' using errcode = '42501';
    end if;
    if (p_position = 'STAFF') <> (p_sub_event is not null) then
      raise exception 'Staff harus ditugaskan ke satu sub-event. Jabatan lain memiliki akses semua sub-event.';
    end if;
    if p_sub_event is not null and not exists (
      select 1 from public.event_sub_events where workspace_id = p_workspace and id = p_sub_event
    ) then raise exception 'Sub-event tidak tersedia di workspace ini.'; end if;
    next_role := case when private.is_org_admin_position(p_position) then 'ADMIN' else 'MEMBER' end;
  end if;

  if current_member.role = 'ADMIN' and (p_remove or next_role = 'MEMBER') and not exists (
    select 1 from public.workspace_members membership
    join auth.users account on account.id = membership.user_id
    where membership.workspace_id = p_workspace and membership.role = 'ADMIN' and membership.user_id <> subject
      and account.email_confirmed_at is not null and private.is_its_email(account.email)
  ) then raise exception 'Admin terakhir tidak dapat dicabut atau diturunkan jabatannya.'; end if;

  if p_remove then
    delete from public.workspace_members where workspace_id = p_workspace and user_id = subject;
  elsif p_member is null then
    insert into public.workspace_members (workspace_id, user_id, role, position, sub_event_id)
    values (p_workspace, subject, next_role, p_position, p_sub_event);
  else
    update public.workspace_members
    set role = next_role, position = p_position, sub_event_id = p_sub_event
    where workspace_id = p_workspace and user_id = subject;
  end if;

  insert into private.workspace_audit (workspace_id, actor_id, subject_id, action, changes)
  values (
    p_workspace, auth.uid(), subject,
    case when p_remove then 'MEMBER_REMOVE' when p_member is null then 'MEMBER_ADD' else 'MEMBER_UPDATE' end,
    jsonb_build_object(
      'from', current_member.position, 'to', p_position,
      'old_sub_event', current_member.sub_event_id, 'new_sub_event', p_sub_event
    )
  );
  return subject;
end;
$$;

create or replace function public.workspace_invites_bulk_save(p_workspace uuid, p_rows jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  actor_pos public.organization_position;
  row_item jsonb;
  row_index integer := 0;
  row_email text;
  row_pos_text text;
  row_pos public.organization_position;
  row_sub_event uuid;
  existing_user_id uuid;
  existing_invite_pos public.organization_position;
  next_role public.workspace_role;
  activated_count integer := 0;
  queued_count integer := 0;
  skipped_count integer := 0;
  rejected jsonb := '[]'::jsonb;
begin
  perform private.org_admin_position(p_workspace);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text, 2028));
  actor_pos := private.org_admin_position(p_workspace);

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Daftar panitia harus berupa array.';
  end if;
  if jsonb_array_length(p_rows) = 0 then
    raise exception 'Minimal masukkan 1 baris panitia.';
  end if;
  if jsonb_array_length(p_rows) > 350 then
    raise exception 'Maksimal 350 baris per unggahan CSV.';
  end if;

  for row_item in select value from jsonb_array_elements(p_rows) loop
    row_index := row_index + 1;
    row_email := lower(btrim(coalesce(row_item->>'email', '')));
    row_pos_text := upper(btrim(coalesce(row_item->>'position', '')));

    if not private.is_its_email(row_email) then
      rejected := rejected || jsonb_build_object('row', row_index, 'email', row_email, 'reason', 'Harus email @student.its.ac.id.');
      continue;
    end if;

    if row_pos_text not in ('PO', 'BPH', 'KADIV', 'WAKADIV', 'KASUBDIV', 'WAKASUBDIV', 'STAFF_AHLI', 'STAFF') then
      rejected := rejected || jsonb_build_object('row', row_index, 'email', row_email, 'reason', 'Jabatan tidak valid.');
      continue;
    end if;
    row_pos := row_pos_text::public.organization_position;

    if not private.can_manage_position(actor_pos, row_pos) then
      rejected := rejected || jsonb_build_object('row', row_index, 'email', row_email, 'reason', 'Jabatan berada di luar wewenang Anda.');
      continue;
    end if;

    begin
      row_sub_event := nullif(btrim(coalesce(row_item->>'sub_event_id', '')), '')::uuid;
    exception when invalid_text_representation then
      rejected := rejected || jsonb_build_object('row', row_index, 'email', row_email, 'reason', 'ID sub-event tidak valid.');
      continue;
    end;

    if (row_pos = 'STAFF') <> (row_sub_event is not null) then
      rejected := rejected || jsonb_build_object(
        'row', row_index,
        'email', row_email,
        'reason', 'Staff wajib memiliki 1 sub-event; jabatan lain tidak boleh terikat 1 sub-event.'
      );
      continue;
    end if;

    if row_sub_event is not null and not exists (
      select 1 from public.event_sub_events e
      where e.workspace_id = p_workspace and e.id = row_sub_event
    ) then
      rejected := rejected || jsonb_build_object('row', row_index, 'email', row_email, 'reason', 'Sub-event tidak ditemukan di workspace ini.');
      continue;
    end if;

    select u.id into existing_user_id
    from auth.users u
    join public.profiles p on p.id = u.id
    where lower(u.email) = row_email and u.email_confirmed_at is not null
    limit 1;

    if existing_user_id is not null then
      if exists (
        select 1 from public.workspace_members m
        where m.workspace_id = p_workspace and m.user_id = existing_user_id
      ) then
        skipped_count := skipped_count + 1;
        continue;
      end if;

      next_role := case when private.is_org_admin_position(row_pos) then 'ADMIN' else 'MEMBER' end;
      insert into public.workspace_members (workspace_id, user_id, role, position, sub_event_id)
      values (p_workspace, existing_user_id, next_role, row_pos, row_sub_event);

      update private.workspace_invites
      set claimed_at = statement_timestamp(), claimed_by = existing_user_id
      where workspace_id = p_workspace and email = row_email and claimed_at is null;

      insert into private.workspace_audit (workspace_id, actor_id, subject_id, action, changes)
      values (
        p_workspace, actor_id, existing_user_id, 'BULK_MEMBER_ADD',
        jsonb_build_object('position', row_pos, 'sub_event_id', row_sub_event)
      );
      activated_count := activated_count + 1;
    else
      select i.position into existing_invite_pos
      from private.workspace_invites i
      where i.workspace_id = p_workspace and i.email = row_email and i.claimed_at is null
      limit 1;

      if found then
        if not private.can_manage_position(actor_pos, existing_invite_pos) then
          rejected := rejected || jsonb_build_object('row', row_index, 'email', row_email, 'reason', 'Undangan sebelumnya berada di luar wewenang Anda.');
          continue;
        end if;
        update private.workspace_invites
        set position = row_pos, sub_event_id = row_sub_event, invited_by = actor_id, created_at = statement_timestamp()
        where workspace_id = p_workspace and email = row_email and claimed_at is null;
      else
        insert into private.workspace_invites (workspace_id, email, position, sub_event_id, invited_by)
        values (p_workspace, row_email, row_pos, row_sub_event, actor_id);
      end if;
      queued_count := queued_count + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'activated', activated_count,
    'queued', queued_count,
    'skipped', skipped_count,
    'rejected', rejected
  );
end;
$$;

create or replace function public.workspace_invite_revoke(p_workspace uuid, p_invite uuid)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_pos public.organization_position;
  inv_pos public.organization_position;
  removed_id uuid;
begin
  perform private.org_admin_position(p_workspace);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text, 2028));
  actor_pos := private.org_admin_position(p_workspace);

  select position into inv_pos
  from private.workspace_invites
  where workspace_id = p_workspace and id = p_invite and claimed_at is null;

  if not found then
    raise exception 'Undangan tertunda tidak ditemukan.';
  end if;
  if not private.can_manage_position(actor_pos, inv_pos) then
    raise exception 'Anda tidak memiliki wewenang untuk mencabut undangan jabatan ini.' using errcode = '42501';
  end if;

  delete from private.workspace_invites
  where workspace_id = p_workspace and id = p_invite and claimed_at is null
  returning id into removed_id;

  return removed_id;
end;
$$;

-- 6. Modul Keuangan: blokir total STAFF_AHLI & STAFF; izinkan PO..WAKASUBDIV (+ OWNER personal)
create or replace function public.finance_summary(p_workspace uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_position public.organization_position := finance.require_position(p_workspace);
  total_income numeric;
  total_outgoing numeric;
begin
  if not private.can_access_finance(actor_position) then
    raise exception 'Akses kas dan arus cash flow hanya tersedia untuk Kasubdiv/Wakasubdiv ke atas.' using errcode = '42501';
  end if;

  select coalesce(sum(amount) filter (where kind = 'INCOME'), 0),
    coalesce(sum(amount) filter (where kind in ('EXPENSE', 'SETORAN')), 0)
  into total_income, total_outgoing
  from finance.transactions where workspace_id = p_workspace and status = 'APPROVED';

  return jsonb_build_object(
    'income', trim_scale(total_income)::text,
    'outgoing', trim_scale(total_outgoing)::text,
    'balance', trim_scale(total_income - total_outgoing)::text
  );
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
  if not private.can_access_finance(actor_position) then
    raise exception 'Detail kas dan arus cash flow hanya tersedia untuk Kasubdiv/Wakasubdiv ke atas.' using errcode = '42501';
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
    'members', case when private.is_org_admin_position(actor_position) then (
      select coalesce(jsonb_agg(jsonb_build_object('id', membership.user_id, 'label', split_part(account.email, '@', 1))
        order by account.email), '[]')
      from public.workspace_members membership join auth.users account on account.id = membership.user_id
      where membership.workspace_id = p_workspace
    ) else '[]'::jsonb end
  );
end;
$$;

create or replace function finance.write_core(p_workspace uuid, p_action text, p_input jsonb, p_request uuid)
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
  if not private.can_access_finance(actor_position)
    or (actor_position in ('KASUBDIV', 'WAKASUBDIV') and p_action <> 'TRANSACTION_SUBMIT') then
    raise exception 'Anda tidak memiliki izin untuk aksi keuangan ini.' using errcode = '42501';
  end if;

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

-- 7. Event Hub & VIP: PO..WAKASUBDIV kelola penuh; STAFF_AHLI & STAFF ajukan progres & update lokasi VIP
create or replace function event_ops.require_scope(p_workspace uuid, p_event uuid)
returns public.organization_position
language plpgsql stable
set search_path = ''
as $$
declare
  actor_position public.organization_position;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  select member.position into actor_position
  from public.workspace_members member
  join public.event_sub_events sub_event on sub_event.workspace_id = member.workspace_id
  where member.workspace_id = p_workspace and sub_event.id = p_event and member.user_id = auth.uid()
    and (
      private.has_full_event_scope(member.position)
      or (member.position = 'STAFF' and member.sub_event_id = p_event)
    );
  if not found then raise exception 'Sub-event tidak tersedia.' using errcode = '42501'; end if;
  return actor_position;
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
          and (private.has_full_event_scope(member.position) or member.sub_event_id = p_event)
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

create or replace function public.event_hub_detail(p_workspace uuid, p_event uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_position public.organization_position := event_ops.require_scope(p_workspace, p_event);
begin
  return jsonb_build_object(
    'stations', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', station.id, 'name', station.name, 'location', station.location, 'ready', station.ready,
        'checked_at', station.checked_at, 'checked_by', split_part(checker.email, '@', 1)
      ) order by station.name, station.id), '[]')
      from event_ops.stations station
      left join auth.users checker on checker.id = station.checked_by
      where station.workspace_id = p_workspace and station.sub_event_id = p_event
    ),
    'rundown', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', item.id, 'title', item.title, 'station', station.name, 'station_id', item.station_id,
        'start', to_char(item.starts_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI'),
        'end', to_char(item.ends_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI'),
        'note', item.note
      ) order by item.starts_at, item.id), '[]')
      from event_ops.rundown item left join event_ops.stations station on station.id = item.station_id
      where item.workspace_id = p_workspace and item.sub_event_id = p_event
    ),
    'tasks', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', task.id, 'title', task.title, 'station', station.name, 'station_id', task.station_id,
        'owner_id', task.owner_id, 'owner', split_part(owner.email, '@', 1),
        'progress', task.progress, 'history', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', proposal.id, 'previous_progress', proposal.previous_progress, 'progress', proposal.progress,
            'status', proposal.status, 'note', proposal.note, 'proposed_at', proposal.proposed_at,
            'proposed_by', split_part(author.email, '@', 1), 'reviewed_at', proposal.reviewed_at,
            'reviewed_by', split_part(reviewer.email, '@', 1), 'review_note', proposal.review_note
          ) order by proposal.proposed_at desc, proposal.id desc)
          from event_ops.progress_updates proposal
          join auth.users author on author.id = proposal.proposed_by
          left join auth.users reviewer on reviewer.id = proposal.reviewed_by
          where proposal.task_id = task.id
        ), '[]')
      ) order by task.title, task.id), '[]')
      from event_ops.tasks task
      join auth.users owner on owner.id = task.owner_id
      left join event_ops.stations station on station.id = task.station_id
      where task.workspace_id = p_workspace and task.sub_event_id = p_event
    ),
    'members', case when private.can_manage_event(actor_position) then (
      select coalesce(jsonb_agg(jsonb_build_object('id', member.user_id, 'label', split_part(account.email, '@', 1))
        order by account.email), '[]')
      from public.workspace_members member join auth.users account on account.id = member.user_id
      where member.workspace_id = p_workspace and account.email_confirmed_at is not null
        and private.is_its_email(account.email)
        and (private.has_full_event_scope(member.position) or member.sub_event_id = p_event)
    ) else '[]'::jsonb end
  );
end;
$$;

create or replace function public.event_hub_write(p_workspace uuid, p_event uuid, p_command text, p_input jsonb, p_request uuid)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_position public.organization_position;
  actor uuid := auth.uid();
  receipt event_ops.requests;
  result uuid;
begin
  if p_request is null or p_command is null or jsonb_typeof(p_input) is distinct from 'object'
    or octet_length(p_input::text) > 8192 then raise exception 'Permintaan tidak valid.'; end if;

  perform event_ops.require_scope(p_workspace, p_event);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text, 2028));
  actor_position := event_ops.require_scope(p_workspace, p_event);
  if p_command <> 'PROGRESS_PROPOSE' and not private.can_manage_event(actor_position) then
    raise exception 'Aksi ini hanya tersedia untuk pengelola sub-event (Kasubdiv/Wakasubdiv ke atas).' using errcode = '42501';
  end if;

  select * into receipt from event_ops.requests
  where sub_event_id = p_event and actor_id = actor and request_id = p_request;
  if found then
    if receipt.command <> p_command or receipt.input <> p_input then raise exception 'ID permintaan sudah dipakai.'; end if;
    return receipt.result;
  end if;

  case p_command
    when 'PROGRESS_PROPOSE' then result := event_ops.propose(p_workspace, p_event, p_input);
    when 'PROGRESS_REVIEW' then result := event_ops.review(p_workspace, p_event, p_input);
    else result := event_ops.save_plan(p_workspace, p_event, p_command, p_input);
  end case;

  insert into event_ops.requests (sub_event_id, actor_id, request_id, command, input, result)
  values (p_event, actor, p_request, p_command, p_input, result);
  return result;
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
    if not private.can_manage_event(actor_position) then
      raise exception 'Hanya pengelola sub-event (Kasubdiv/Wakasubdiv ke atas) yang dapat menghapus tamu VIP.' using errcode = '42501';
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
    if not private.can_manage_event(actor_position) then
      raise exception 'Hanya pengelola sub-event (Kasubdiv/Wakasubdiv ke atas) yang dapat menambah tamu VIP.' using errcode = '42501';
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

-- 8. Docs Explorer & Feed Announcements
create or replace function public.docs_list(p_workspace uuid, p_sub_event uuid default null)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_row record;
begin
  select * into actor_row from docs_ops.require_member(p_workspace);

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', resource.id,
      'workspace_id', resource.workspace_id,
      'sub_event_id', resource.sub_event_id,
      'sub_event', sub_event.name,
      'kind', resource.kind,
      'title', resource.title,
      'external_id', resource.external_id,
      'url', resource.url,
      'sheet_range', resource.sheet_range,
      'note', resource.note,
      'created_at', resource.created_at
    ) order by resource.kind, lower(resource.title), resource.id)
    from docs_ops.resources resource
    left join public.event_sub_events sub_event on sub_event.id = resource.sub_event_id
    where resource.workspace_id = p_workspace
      and resource.archived_at is null
      and (p_sub_event is null or resource.sub_event_id = p_sub_event)
      and (
        private.has_full_event_scope(actor_row.actor_position)
        or resource.sub_event_id is null
        or resource.sub_event_id = actor_row.actor_sub_event
      )
  ), '[]'::jsonb);
end;
$$;

create or replace function public.docs_save(p_workspace uuid, p_input jsonb)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_row record;
  target uuid := nullif(p_input->>'id', '')::uuid;
  action text := coalesce(nullif(p_input->>'action', ''), 'SAVE');
  sub_event uuid := nullif(p_input->>'sub_event_id', '')::uuid;
  requested_kind docs_ops.resource_kind;
  requested_title text := btrim(coalesce(p_input->>'title', ''));
  requested_external text := btrim(coalesce(p_input->>'external_id', ''));
  requested_url text := btrim(coalesce(p_input->>'url', ''));
  requested_range text := nullif(btrim(coalesce(p_input->>'sheet_range', '')), '');
  requested_note text := nullif(btrim(coalesce(p_input->>'note', '')), '');
  saved_id uuid;
begin
  select * into actor_row from docs_ops.require_member(p_workspace);
  if not private.is_org_admin_position(actor_row.actor_position) then
    raise exception 'Hanya PO, BPH, Kadiv, atau Wakadiv yang dapat mengelola tautan dokumen.' using errcode = '42501';
  end if;

  if action = 'ARCHIVE' then
    if target is null then
      raise exception 'ID dokumen wajib diisi untuk pengarsipan.';
    end if;
    update docs_ops.resources
    set archived_at = statement_timestamp()
    where workspace_id = p_workspace and id = target and archived_at is null
    returning id into saved_id;
    if saved_id is null then
      raise exception 'Dokumen tidak ditemukan atau sudah diarsipkan.';
    end if;
    return saved_id;
  end if;

  if p_input->>'kind' not in ('DRIVE_FOLDER', 'SPREADSHEET', 'CANVA') then
    raise exception 'Jenis sumber harus DRIVE_FOLDER, SPREADSHEET, atau CANVA.';
  end if;
  requested_kind := (p_input->>'kind')::docs_ops.resource_kind;

  if char_length(requested_title) not between 1 and 120 then
    raise exception 'Judul dokumen harus antara 1 dan 120 karakter.';
  end if;
  if requested_external !~ '^[A-Za-z0-9_-]{10,200}$' then
    raise exception 'ID sumber eksternal tidak valid.';
  end if;
  if requested_url !~ '^https://(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)/' then
    raise exception 'Tautan harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.';
  end if;

  if sub_event is not null and not exists (
    select 1 from public.event_sub_events item
    where item.workspace_id = p_workspace and item.id = sub_event
  ) then
    raise exception 'Sub-event tidak ditemukan di workspace ini.';
  end if;

  if target is null then
    insert into docs_ops.resources (
      workspace_id, sub_event_id, kind, title, external_id, url, sheet_range, note, created_by
    )
    values (
      p_workspace, sub_event, requested_kind, requested_title, requested_external,
      requested_url, requested_range, requested_note, auth.uid()
    )
    returning id into saved_id;
  else
    update docs_ops.resources
    set sub_event_id = sub_event,
        kind = requested_kind,
        title = requested_title,
        external_id = requested_external,
        url = requested_url,
        sheet_range = requested_range,
        note = requested_note
    where workspace_id = p_workspace and id = target and archived_at is null
    returning id into saved_id;
    if saved_id is null then
      raise exception 'Dokumen tidak ditemukan atau sudah diarsipkan.';
    end if;
  end if;

  return saved_id;
end;
$$;

create or replace function public.feed_list(p_workspace uuid, p_sub_event uuid default null, p_limit integer default 30)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_row record;
  safe_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
begin
  select * into actor_row from feed_ops.require_member(p_workspace);

  return coalesce((
    select jsonb_agg(item_row order by item_row.created_at desc, item_row.id desc)
    from (
      select
        item.id,
        item.workspace_id,
        item.sub_event_id,
        sub_event.name as sub_event,
        item.kind,
        item.title,
        item.body,
        split_part(author.email, '@', 1) as author,
        item.created_at,
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', delivery.id,
            'channel', delivery.channel,
            'target', delivery.target,
            'status', delivery.status,
            'detail', delivery.detail,
            'sent_at', delivery.sent_at
          ) order by delivery.sent_at desc, delivery.id desc)
          from feed_ops.deliveries delivery
          where delivery.feed_item_id = item.id
        ), '[]'::jsonb) as deliveries,
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'user_id', ack.user_id,
            'actor', split_part(ack_user.email, '@', 1),
            'pos_label', ack.pos_label,
            'acknowledged_at', ack.acknowledged_at
          ) order by ack.acknowledged_at asc, ack.user_id asc)
          from feed_ops.acknowledgements ack
          join auth.users ack_user on ack_user.id = ack.user_id
          where ack.feed_item_id = item.id
        ), '[]'::jsonb) as acknowledgements
      from feed_ops.items item
      join auth.users author on author.id = item.author_id
      left join public.event_sub_events sub_event on sub_event.id = item.sub_event_id
      where item.workspace_id = p_workspace
        and (p_sub_event is null or item.sub_event_id = p_sub_event)
        and (
          private.has_full_event_scope(actor_row.actor_position)
          or item.sub_event_id is null
          or item.sub_event_id = actor_row.actor_sub_event
        )
      order by item.created_at desc, item.id desc
      limit safe_limit
    ) as item_row
  ), '[]'::jsonb);
end;
$$;

create or replace function public.feed_create(p_workspace uuid, p_input jsonb, p_request uuid)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_row record;
  existing feed_ops.requests;
  sub_event uuid := nullif(p_input->>'sub_event_id', '')::uuid;
  requested_kind feed_ops.item_kind;
  requested_title text := btrim(coalesce(p_input->>'title', ''));
  requested_body text := btrim(coalesce(p_input->>'body', ''));
  created_id uuid;
begin
  select * into actor_row from feed_ops.require_member(p_workspace);
  if not private.has_full_event_scope(actor_row.actor_position) then
    raise exception 'Hanya jabatan Staff Ahli ke atas yang dapat menerbitkan pengumuman.' using errcode = '42501';
  end if;
  if p_request is null then
    raise exception 'ID permintaan wajib diisi.';
  end if;

  select * into existing
  from feed_ops.requests req
  where req.workspace_id = p_workspace and req.actor_id = auth.uid() and req.request_id = p_request;

  if found then
    if existing.input is distinct from p_input then
      raise exception 'ID permintaan sudah dipakai dengan isi berbeda.';
    end if;
    return existing.result;
  end if;

  if p_input->>'kind' not in ('STATUS_UPDATE', 'DELAY_ALERT', 'WEATHER_PLAN_B', 'POS_CHECKIN', 'ANNOUNCEMENT') then
    raise exception 'Jenis pengumuman tidak valid.';
  end if;
  requested_kind := (p_input->>'kind')::feed_ops.item_kind;

  if char_length(requested_title) not between 1 and 120 then
    raise exception 'Judul pengumuman harus antara 1 dan 120 karakter.';
  end if;
  if char_length(requested_body) not between 1 and 2000 then
    raise exception 'Isi pengumuman harus antara 1 dan 2000 karakter.';
  end if;

  if sub_event is not null and not exists (
    select 1 from public.event_sub_events item
    where item.workspace_id = p_workspace and item.id = sub_event
  ) then
    raise exception 'Sub-event tidak ditemukan di workspace ini.';
  end if;

  insert into feed_ops.items (workspace_id, sub_event_id, kind, title, body, author_id)
  values (p_workspace, sub_event, requested_kind, requested_title, requested_body, auth.uid())
  returning id into created_id;

  insert into feed_ops.requests (workspace_id, actor_id, request_id, input, result)
  values (p_workspace, auth.uid(), p_request, p_input, created_id);

  return created_id;
end;
$$;

create or replace function public.feed_record_delivery(
  p_workspace uuid,
  p_item uuid,
  p_channel text,
  p_target text,
  p_status text,
  p_detail text default null
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_row record;
  saved_id uuid;
begin
  select * into actor_row from feed_ops.require_member(p_workspace);
  if not private.has_full_event_scope(actor_row.actor_position) then
    raise exception 'Akses pengiriman pengumuman ditolak.' using errcode = '42501';
  end if;
  if p_channel not in ('WHATSAPP', 'TELEGRAM') then
    raise exception 'Kanal notifikasi tidak valid.';
  end if;
  if p_status not in ('SKIPPED', 'SENT', 'FAILED') then
    raise exception 'Status pengiriman tidak valid.';
  end if;
  if not exists (
    select 1 from feed_ops.items item
    where item.workspace_id = p_workspace and item.id = p_item
      and (private.is_org_admin_position(actor_row.actor_position) or item.author_id = auth.uid())
  ) then
    raise exception 'Pengumuman tidak ditemukan atau bukan milik pengguna.' using errcode = '42501';
  end if;

  insert into feed_ops.deliveries (feed_item_id, workspace_id, channel, target, status, detail)
  values (p_item, p_workspace, p_channel::feed_ops.channel, btrim(p_target), p_status::feed_ops.delivery_status, nullif(left(btrim(coalesce(p_detail, '')), 500), ''))
  returning id into saved_id;

  return saved_id;
end;
$$;

create or replace function public.feed_acknowledge(p_workspace uuid, p_item uuid, p_pos_label text default null)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_row record;
  clean_label text := nullif(btrim(coalesce(p_pos_label, '')), '');
  saved feed_ops.acknowledgements;
begin
  select * into actor_row from feed_ops.require_member(p_workspace);

  if p_item is null then
    raise exception 'ID pengumuman wajib diisi.';
  end if;
  if clean_label is not null and char_length(clean_label) > 80 then
    raise exception 'Nama pos atau unit maksimal 80 karakter.';
  end if;

  if not exists (
    select 1
    from feed_ops.items item
    where item.workspace_id = p_workspace
      and item.id = p_item
      and (
        private.has_full_event_scope(actor_row.actor_position)
        or item.sub_event_id is null
        or item.sub_event_id = actor_row.actor_sub_event
      )
  ) then
    raise exception 'Pengumuman tidak ditemukan dalam cakupan akses Anda.' using errcode = '42501';
  end if;

  insert into feed_ops.acknowledgements (feed_item_id, workspace_id, user_id, pos_label, acknowledged_at)
  values (p_item, p_workspace, auth.uid(), clean_label, statement_timestamp())
  on conflict (feed_item_id, user_id)
  do update set
    pos_label = excluded.pos_label,
    acknowledged_at = statement_timestamp()
  returning * into saved;

  return jsonb_build_object(
    'feed_item_id', saved.feed_item_id,
    'user_id', saved.user_id,
    'pos_label', saved.pos_label,
    'acknowledged_at', saved.acknowledged_at
  );
end;
$$;

-- 9. Ops Overview, Ops Save, Handoff Snapshot, dan Executive Overview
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
      'can_access_finance', private.can_access_finance(m.position),
      'balance', case
        when private.can_access_finance(m.position) then trim_scale(coalesce((
          select sum(case when t.kind = 'INCOME' then t.amount else -t.amount end)
          from finance.transactions t
          where t.workspace_id = m.workspace_id and t.status = 'APPROVED'
        ), 0))::text
        else null
      end,
      'pending_finance_count', case
        when private.can_access_finance(m.position) then (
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
          and (private.has_full_event_scope(m.position) or pu.sub_event_id = m.sub_event_id)
      ),
      'stations_total', (
        select count(*)::integer
        from event_ops.stations st
        where st.workspace_id = m.workspace_id
          and (private.has_full_event_scope(m.position) or st.sub_event_id = m.sub_event_id)
      ),
      'stations_ready', (
        select count(*)::integer
        from event_ops.stations st
        where st.workspace_id = m.workspace_id
          and st.ready
          and (private.has_full_event_scope(m.position) or st.sub_event_id = m.sub_event_id)
      ),
      'tasks_total', (
        select count(*)::integer
        from event_ops.tasks tk
        where tk.workspace_id = m.workspace_id
          and (private.has_full_event_scope(m.position) or tk.sub_event_id = m.sub_event_id)
      ),
      'tasks_avg_progress', coalesce((
        select round(avg(tk.progress))::integer
        from event_ops.tasks tk
        where tk.workspace_id = m.workspace_id
          and (private.has_full_event_scope(m.position) or tk.sub_event_id = m.sub_event_id)
      ), 0)
    ) order by m.workspace_id)
    from public.workspace_members m
    where m.user_id = auth.uid()
      and m.workspace_kind = 'ORGANISASI'
  ), '[]'::jsonb);
end;
$$;
