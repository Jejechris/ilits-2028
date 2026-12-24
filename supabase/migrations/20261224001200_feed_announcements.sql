create schema feed_ops;
revoke all on schema feed_ops from public, anon, authenticated;

create type feed_ops.item_kind as enum (
  'STATUS_UPDATE',
  'DELAY_ALERT',
  'WEATHER_PLAN_B',
  'POS_CHECKIN',
  'ANNOUNCEMENT'
);

create type feed_ops.channel as enum ('WHATSAPP', 'TELEGRAM');
create type feed_ops.delivery_status as enum ('SKIPPED', 'SENT', 'FAILED');

create table feed_ops.items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  sub_event_id uuid,
  kind feed_ops.item_kind not null,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  author_id uuid not null references public.profiles(id),
  created_at timestamptz not null default statement_timestamp(),
  foreign key (workspace_id, sub_event_id) references public.event_sub_events (workspace_id, id)
);

create index feed_items_workspace_created_idx
  on feed_ops.items (workspace_id, created_at desc, id desc);

create table feed_ops.deliveries (
  id uuid primary key default gen_random_uuid(),
  feed_item_id uuid not null references feed_ops.items(id),
  workspace_id uuid not null references public.workspaces(id),
  channel feed_ops.channel not null,
  target text not null check (char_length(btrim(target)) between 1 and 200),
  status feed_ops.delivery_status not null,
  detail text check (detail is null or char_length(detail) <= 500),
  sent_at timestamptz not null default statement_timestamp()
);

create index feed_deliveries_item_idx
  on feed_ops.deliveries (feed_item_id, sent_at desc, id desc);

create table feed_ops.requests (
  workspace_id uuid not null references public.workspaces(id),
  actor_id uuid not null references public.profiles(id),
  request_id uuid not null,
  input jsonb not null,
  result uuid not null,
  primary key (workspace_id, actor_id, request_id)
);

alter table feed_ops.items enable row level security;
alter table feed_ops.deliveries enable row level security;
alter table feed_ops.requests enable row level security;

create function feed_ops.require_member(p_workspace uuid)
returns table (actor_position public.organization_position, actor_sub_event uuid)
language plpgsql stable
set search_path = ''
as $$
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  return query
  select member.position, member.sub_event_id
  from public.workspace_members member
  where member.workspace_id = p_workspace
    and member.workspace_kind = 'ORGANISASI'
    and member.user_id = auth.uid();

  if not found then
    raise exception 'Workspace organisasi tidak tersedia.' using errcode = '42501';
  end if;
end;
$$;

create function public.feed_list(p_workspace uuid, p_sub_event uuid default null, p_limit integer default 30)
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
        ), '[]'::jsonb) as deliveries
      from feed_ops.items item
      join auth.users author on author.id = item.author_id
      left join public.event_sub_events sub_event on sub_event.id = item.sub_event_id
      where item.workspace_id = p_workspace
        and (p_sub_event is null or item.sub_event_id = p_sub_event)
        and (
          actor_row.actor_position in ('KADIV', 'WAKADIV', 'STAFF_AHLI')
          or item.sub_event_id is null
          or item.sub_event_id = actor_row.actor_sub_event
        )
      order by item.created_at desc, item.id desc
      limit safe_limit
    ) as item_row
  ), '[]'::jsonb);
end;
$$;

create function public.feed_create(p_workspace uuid, p_input jsonb, p_request uuid)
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
  if actor_row.actor_position not in ('KADIV', 'WAKADIV', 'STAFF_AHLI') then
    raise exception 'Hanya Kadiv, Wakadiv, atau Staff Ahli yang dapat menerbitkan pengumuman.' using errcode = '42501';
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

create function public.feed_record_delivery(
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
  if actor_row.actor_position not in ('KADIV', 'WAKADIV', 'STAFF_AHLI') then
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
      and (actor_row.actor_position in ('KADIV', 'WAKADIV') or item.author_id = auth.uid())
  ) then
    raise exception 'Pengumuman tidak ditemukan atau bukan milik pengguna.' using errcode = '42501';
  end if;

  insert into feed_ops.deliveries (feed_item_id, workspace_id, channel, target, status, detail)
  values (p_item, p_workspace, p_channel::feed_ops.channel, btrim(p_target), p_status::feed_ops.delivery_status, nullif(left(btrim(coalesce(p_detail, '')), 500), ''))
  returning id into saved_id;

  return saved_id;
end;
$$;

revoke execute on function public.feed_list(uuid, uuid, integer) from public, anon, authenticated, service_role;
revoke execute on function public.feed_create(uuid, jsonb, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.feed_record_delivery(uuid, uuid, text, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.feed_list(uuid, uuid, integer) to authenticated;
grant execute on function public.feed_create(uuid, jsonb, uuid) to authenticated;
grant execute on function public.feed_record_delivery(uuid, uuid, text, text, text, text) to authenticated;
