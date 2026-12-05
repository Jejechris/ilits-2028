create function public.event_hub_detail(p_workspace uuid, p_event uuid)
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
    'members', case when actor_position in ('KADIV', 'WAKADIV') then (
      select coalesce(jsonb_agg(jsonb_build_object('id', member.user_id, 'label', split_part(account.email, '@', 1))
        order by account.email), '[]')
      from public.workspace_members member join auth.users account on account.id = member.user_id
      where member.workspace_id = p_workspace and account.email_confirmed_at is not null
        and private.is_its_email(account.email)
        and (member.position in ('KADIV', 'WAKADIV', 'STAFF_AHLI') or member.sub_event_id = p_event)
    ) else '[]'::jsonb end
  );
end;
$$;

revoke execute on function public.event_hub_detail(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.event_hub_detail(uuid, uuid) to authenticated;
