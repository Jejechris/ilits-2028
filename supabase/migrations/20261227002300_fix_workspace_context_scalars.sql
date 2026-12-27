-- ============================================================================
-- Migrasi 23: Perbaiki variabel record belum terisi (`parent_ws`, `exec_ws`)
--             pada `public.workspace_context` untuk workspace EXECUTIVE & PERSONAL
--             dengan variabel skalar bertipe eksplisit.
-- ============================================================================

create or replace function public.workspace_context(p_workspace uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  em record;
  ws record;
  v_parent_name text := null;
  v_parent_parent_id uuid := null;
  v_exec_id uuid := null;
  v_exec_name text := null;
  prof record;
begin
  if not private.has_verified_its_email() then
    raise exception 'Sesi ITS terverifikasi diperlukan.' using errcode = '42501';
  end if;

  select * into em from private.effective_membership(p_workspace, actor_id);
  if not found then
    return null;
  end if;

  select id, name, kind, unit_type, parent_workspace_id
  into ws
  from public.workspaces
  where id = p_workspace;

  if ws.parent_workspace_id is not null then
    select name, parent_workspace_id
    into v_parent_name, v_parent_parent_id
    from public.workspaces
    where id = ws.parent_workspace_id;
  end if;

  if ws.unit_type = 'EXECUTIVE' then
    v_exec_id := ws.id;
    v_exec_name := ws.name;
  elsif ws.unit_type = 'DIVISION' and ws.parent_workspace_id is not null then
    v_exec_id := ws.parent_workspace_id;
    v_exec_name := v_parent_name;
  elsif ws.unit_type = 'SUB_DIVISION' and v_parent_parent_id is not null then
    select id, name
    into v_exec_id, v_exec_name
    from public.workspaces
    where id = v_parent_parent_id;
  end if;

  select
    u.email,
    split_part(lower(u.email), '@', 1) as username,
    p.full_name,
    (p.password_set_at is not null) as password_configured
  into prof
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = actor_id;

  return jsonb_build_object(
    'workspace_id', ws.id,
    'name', ws.name,
    'kind', ws.kind,
    'unit_type', ws.unit_type,
    'parent_workspace_id', ws.parent_workspace_id,
    'parent_name', v_parent_name,
    'executive_workspace_id', v_exec_id,
    'executive_name', v_exec_name,
    'role', em.role,
    'position', em.position,
    'sub_event_id', em.sub_event_id,
    'inherited', em.inherited,
    'user_email', prof.email,
    'user_username', prof.username,
    'user_full_name', prof.full_name,
    'password_configured', coalesce(prof.password_configured, false),
    'can_create_child', (
      (ws.unit_type = 'EXECUTIVE' and em.position in ('PO', 'BPH'))
      or (ws.unit_type = 'DIVISION' and em.position in ('PO', 'BPH', 'KADIV', 'WAKADIV'))
    ),
    'children', case
      when ws.kind = 'ORGANISASI' and ws.unit_type in ('EXECUTIVE', 'DIVISION') then coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', cw.id,
          'name', cw.name,
          'unit_type', cw.unit_type,
          'member_count', (select count(*)::integer from public.workspace_members wm where wm.workspace_id = cw.id),
          'sub_event_count', (select count(*)::integer from public.event_sub_events se where se.workspace_id = cw.id),
          'child_count', (select count(*)::integer from public.workspaces gcw where gcw.parent_workspace_id = cw.id),
          'can_access_finance', private.can_access_finance(cem.position),
          'balance', case
            when private.can_access_finance(cem.position) then trim_scale(coalesce((
              select sum(case when t.kind = 'INCOME' then t.amount else -t.amount end)
              from finance.transactions t
              where t.workspace_id = cw.id and t.status = 'APPROVED'
            ), 0))::text
            else null
          end,
          'pending_finance_count', case
            when private.can_access_finance(cem.position) then (
              select count(*)::integer from finance.transactions t
              where t.workspace_id = cw.id and t.status = 'PENDING'
            )
            else 0
          end,
          'pending_progress_count', (
            select count(*)::integer from event_ops.progress_updates pu
            where pu.workspace_id = cw.id and pu.status = 'PENDING'
          ),
          'tasks_avg_progress', coalesce((
            select round(avg(tk.progress))::integer from event_ops.tasks tk where tk.workspace_id = cw.id
          ), 0)
        ) order by lower(cw.name), cw.id)
        from public.workspaces cw
        cross join lateral private.effective_membership(cw.id, actor_id) cem
        where cw.parent_workspace_id = ws.id
      ), '[]'::jsonb)
      else '[]'::jsonb
    end,
    'switcher', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', aw.workspace_id,
        'name', aw.name,
        'unit_type', aw.unit_type,
        'parent_workspace_id', aw.parent_workspace_id,
        'position', aw.position
      ) order by
        case aw.unit_type when 'EXECUTIVE' then 1 when 'DIVISION' then 2 when 'SUB_DIVISION' then 3 else 4 end,
        lower(aw.name),
        aw.workspace_id
      )
      from private.accessible_workspaces_for(actor_id) aw
      where aw.kind = 'ORGANISASI'
    ), '[]'::jsonb)
  );
end;
$$;
