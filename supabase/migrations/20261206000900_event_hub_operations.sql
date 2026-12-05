create function event_ops.require_scope(p_workspace uuid, p_event uuid)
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
    and (member.position in ('KADIV', 'WAKADIV', 'STAFF_AHLI')
      or (member.position = 'STAFF' and member.sub_event_id = p_event));
  if not found then raise exception 'Sub-event tidak tersedia.' using errcode = '42501'; end if;
  return actor_position;
end;
$$;

create function event_ops.at_jakarta(p_value text)
returns timestamptz
language plpgsql immutable
set search_path = ''
as $$
begin
  if nullif(p_value, '') is null then return null; end if;
  if p_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$' then
    raise exception 'Gunakan tanggal dan jam WIB yang valid.';
  end if;
  return p_value::timestamp at time zone 'Asia/Jakarta';
end;
$$;

create function event_ops.save_plan(p_workspace uuid, p_event uuid, p_command text, p_input jsonb)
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
  start_time timestamptz;
  end_time timestamptz;
begin
  case p_command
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

create function event_ops.propose(p_workspace uuid, p_event uuid, p_input jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  task event_ops.tasks;
  progress_value integer;
  proposal uuid;
begin
  if jsonb_typeof(p_input->'progress') is distinct from 'number' or (p_input->>'progress') !~ '^[0-9]{1,3}$' then
    raise exception 'Progres harus berupa angka bulat antara 0 dan 100.';
  end if;
  progress_value := (p_input->>'progress')::integer;
  if progress_value > 100 then raise exception 'Progres harus di antara 0 dan 100.'; end if;

  select * into task from event_ops.tasks
  where workspace_id = p_workspace and sub_event_id = p_event and id = (p_input->>'task')::uuid;
  if not found then raise exception 'Tugas tidak ditemukan di sub-event ini.'; end if;
  if progress_value = task.progress then raise exception 'Progres sama dengan nilai yang sudah disetujui.'; end if;
  if exists (select 1 from event_ops.progress_updates progress where progress.task_id = task.id and progress.status = 'PENDING') then
    raise exception 'Tugas ini masih memiliki pengajuan menunggu.';
  end if;

  insert into event_ops.progress_updates (workspace_id, sub_event_id, task_id, previous_progress, progress, proposed_by, note)
  values (p_workspace, p_event, task.id, task.progress, progress_value, auth.uid(), nullif(btrim(p_input->>'note'), ''))
  returning id into proposal;
  return proposal;
end;
$$;

create function event_ops.review(p_workspace uuid, p_event uuid, p_input jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  proposal event_ops.progress_updates;
  approved boolean;
  decision_note text := nullif(btrim(p_input->>'note'), '');
begin
  if jsonb_typeof(p_input->'approve') is distinct from 'boolean' then raise exception 'Pilih keputusan progres.'; end if;
  approved := (p_input->>'approve')::boolean;
  if not approved and decision_note is null then raise exception 'Alasan penolakan wajib diisi.'; end if;
  select * into proposal from event_ops.progress_updates
  where workspace_id = p_workspace and sub_event_id = p_event and id = (p_input->>'id')::uuid;
  if not found then raise exception 'Pengajuan tidak tersedia di sub-event ini.'; end if;
  if proposal.status <> 'PENDING' then raise exception 'Pengajuan sudah ditinjau.'; end if;

  if approved then
    update event_ops.tasks set progress = proposal.progress
    where id = proposal.task_id and progress = proposal.previous_progress;
    if not found then raise exception 'Progres sudah berubah. Tinjau nilai terbaru.'; end if;
  end if;
  update event_ops.progress_updates
  set status = case when approved then 'APPROVED'::event_ops.progress_status else 'REJECTED'::event_ops.progress_status end,
    reviewed_by = auth.uid(), reviewed_at = statement_timestamp(), review_note = decision_note
  where id = proposal.id;
  return proposal.id;
end;
$$;

create function public.event_hub_write(p_workspace uuid, p_event uuid, p_command text, p_input jsonb, p_request uuid)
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
  -- Gunakan kunci yang sama dengan mutasi keanggotaan agar pencabutan akses dan penulisan tetap berurutan.
  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text, 2028));
  actor_position := event_ops.require_scope(p_workspace, p_event);
  if p_command <> 'PROGRESS_PROPOSE' and actor_position not in ('KADIV', 'WAKADIV') then
    raise exception 'Aksi ini hanya tersedia untuk admin sub-event.' using errcode = '42501';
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

revoke execute on function public.event_hub_write(uuid, uuid, text, jsonb, uuid) from public, anon, authenticated, service_role;
grant execute on function public.event_hub_write(uuid, uuid, text, jsonb, uuid) to authenticated;
