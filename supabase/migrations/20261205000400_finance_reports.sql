create function public.finance_summary(p_workspace uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  total_income numeric;
  total_outgoing numeric;
begin
  perform finance.require_position(p_workspace);

  select coalesce(sum(amount) filter (where kind = 'INCOME'), 0),
    coalesce(sum(amount) filter (where kind in ('EXPENSE', 'SETORAN')), 0)
  into total_income, total_outgoing
  from finance.transactions where workspace_id = p_workspace and status = 'APPROVED';

  return jsonb_build_object('income', trim_scale(total_income)::text,
    'outgoing', trim_scale(total_outgoing)::text, 'balance', trim_scale(total_income - total_outgoing)::text);
end;
$$;

create function public.finance_detail(p_workspace uuid, p_page integer default 0)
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
          trim_scale(entry.amount)::text as amount, entry.note, category.name as category, detail.name as category_detail,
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

revoke execute on function public.finance_summary(uuid), public.finance_detail(uuid, integer) from public, anon, authenticated;
grant execute on function public.finance_summary(uuid), public.finance_detail(uuid, integer) to authenticated;
