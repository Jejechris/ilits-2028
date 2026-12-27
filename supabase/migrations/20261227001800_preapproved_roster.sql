-- Pre-Approved Roster / Import CSV Panitia (skala 300+ panitia):
-- Kadiv/Wakadiv dapat mengunggah daftar email @student.its.ac.id + jabatan + sub-event.
-- Akun yang sudah terverifikasi langsung aktif menjadi anggota; yang belum login akan
-- otomatis aktif segera setelah menyelesaikan verifikasi OTP pertama.

create table private.workspace_invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null check (private.is_its_email(email) and email = lower(btrim(email))),
  position public.organization_position not null check (position <> 'OWNER'),
  sub_event_id uuid,
  invited_by uuid not null references public.profiles(id),
  created_at timestamptz not null default statement_timestamp(),
  claimed_at timestamptz,
  claimed_by uuid references public.profiles(id),
  check ((position = 'STAFF') = (sub_event_id is not null)),
  foreign key (workspace_id, sub_event_id)
    references public.event_sub_events (workspace_id, id) on delete cascade
);

create unique index workspace_invites_pending_unique_idx
  on private.workspace_invites (workspace_id, email)
  where claimed_at is null;

create index workspace_invites_email_pending_idx
  on private.workspace_invites (email)
  where claimed_at is null;

create index workspace_invites_workspace_sub_event_idx
  on private.workspace_invites (workspace_id, sub_event_id);

create index workspace_invites_invited_by_idx
  on private.workspace_invites (invited_by);

create index workspace_invites_claimed_by_idx
  on private.workspace_invites (claimed_by);

alter table private.workspace_invites enable row level security;

-- Mengaktifkan seluruh undangan tertunda untuk satu akun ITS terverifikasi secara atomik & idempoten.
create function private.claim_invites_for_user(p_user_id uuid, p_email text)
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

  -- Pastikan profil ada (penting jika dipanggil dari trigger insert/update auth.users).
  insert into public.profiles (id) values (p_user_id) on conflict (id) do nothing;

  for inv in
    select i.id, i.workspace_id, i.position, i.sub_event_id
    from private.workspace_invites i
    where i.email = clean_email and i.claimed_at is null
    order by i.workspace_id, i.created_at, i.id
  loop
    perform pg_advisory_xact_lock(hashtextextended(inv.workspace_id::text, 2028));

    -- Re-check setelah advisory lock agar aman dari race condition.
    if not exists (
      select 1 from private.workspace_invites
      where id = inv.id and claimed_at is null
    ) then
      continue;
    end if;

    next_role := case when inv.position in ('KADIV', 'WAKADIV') then 'ADMIN' else 'MEMBER' end;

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

create function private.handle_user_verified_invites()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.email_confirmed_at is not null
    and private.is_its_email(new.email)
    and (tg_op = 'INSERT' or old.email_confirmed_at is null) then
    perform private.claim_invites_for_user(new.id, new.email);
  end if;
  return new;
end;
$$;

create trigger on_auth_user_verified_claim_invites
after insert or update of email_confirmed_at on auth.users
for each row execute function private.handle_user_verified_invites();

-- RPC idempoten yang dipanggil aplikasi setelah login untuk memastikan seluruh invite aktif.
create function public.workspace_claim_invites()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  actor_email text;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  select email into actor_email from auth.users where id = actor_id;
  return private.claim_invites_for_user(actor_id, actor_email);
end;
$$;

create function public.workspace_invites_list(p_workspace uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform private.require_org_admin(p_workspace);

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', inv.id,
      'email', inv.email,
      'position', inv.position,
      'sub_event_id', inv.sub_event_id,
      'sub_event', ev.name,
      'invited_by', split_part(inviter.email, '@', 1),
      'created_at', inv.created_at
    ) order by inv.created_at desc, inv.email asc)
    from private.workspace_invites inv
    left join public.event_sub_events ev on ev.id = inv.sub_event_id
    left join auth.users inviter on inviter.id = inv.invited_by
    where inv.workspace_id = p_workspace
      and inv.claimed_at is null
  ), '[]'::jsonb);
end;
$$;

create function public.workspace_invites_bulk_save(p_workspace uuid, p_rows jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  row_item jsonb;
  row_index integer := 0;
  row_email text;
  row_pos_text text;
  row_pos public.organization_position;
  row_sub_event uuid;
  existing_user_id uuid;
  next_role public.workspace_role;
  activated_count integer := 0;
  queued_count integer := 0;
  skipped_count integer := 0;
  rejected jsonb := '[]'::jsonb;
begin
  perform private.require_org_admin(p_workspace);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text, 2028));
  perform private.require_org_admin(p_workspace);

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

    if row_pos_text not in ('KADIV', 'WAKADIV', 'STAFF_AHLI', 'STAFF') then
      rejected := rejected || jsonb_build_object('row', row_index, 'email', row_email, 'reason', 'Jabatan tidak valid.');
      continue;
    end if;
    row_pos := row_pos_text::public.organization_position;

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

    -- Cek apakah akun ITS sudah ada & terverifikasi di auth.users.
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

      next_role := case when row_pos in ('KADIV', 'WAKADIV') then 'ADMIN' else 'MEMBER' end;
      insert into public.workspace_members (workspace_id, user_id, role, position, sub_event_id)
      values (p_workspace, existing_user_id, next_role, row_pos, row_sub_event);

      -- Bersihkan invite tertunda jika ada untuk email yang sama.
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
      -- Jika sudah ada invite pending untuk email ini di workspace ini, perbarui jabatan/sub-event-nya.
      if exists (
        select 1 from private.workspace_invites
        where workspace_id = p_workspace and email = row_email and claimed_at is null
      ) then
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

create function public.workspace_invite_revoke(p_workspace uuid, p_invite uuid)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  removed_id uuid;
begin
  perform private.require_org_admin(p_workspace);
  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text, 2028));
  perform private.require_org_admin(p_workspace);

  delete from private.workspace_invites
  where workspace_id = p_workspace and id = p_invite and claimed_at is null
  returning id into removed_id;

  if removed_id is null then
    raise exception 'Undangan tertunda tidak ditemukan.';
  end if;
  return removed_id;
end;
$$;

revoke all on function private.claim_invites_for_user(uuid, text), private.handle_user_verified_invites()
  from public, anon, authenticated;
revoke execute on function public.workspace_claim_invites() from public, anon, authenticated, service_role;
revoke execute on function public.workspace_invites_list(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.workspace_invites_bulk_save(uuid, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.workspace_invite_revoke(uuid, uuid) from public, anon, authenticated, service_role;

grant execute on function public.workspace_claim_invites() to authenticated;
grant execute on function public.workspace_invites_list(uuid) to authenticated;
grant execute on function public.workspace_invites_bulk_save(uuid, jsonb) to authenticated;
grant execute on function public.workspace_invite_revoke(uuid, uuid) to authenticated;
