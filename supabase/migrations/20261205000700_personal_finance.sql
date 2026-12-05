alter table finance.transactions
  drop constraint transactions_check,
  add column personal_record boolean not null default false,
  add constraint transactions_approval_check check (
    (status in ('PENDING', 'REJECTED') and approved_by is null and approved_at is null
      and not self_approved and not personal_record)
    or (status in ('APPROVED', 'VOID') and approved_by is not null and approved_at is not null
      and ((personal_record and approved_by = created_by and not self_approved)
        or (not personal_record and self_approved = (approved_by = created_by)
          and (not self_approved or approved_at >= created_at + interval '24 hours'))))
  );

alter function public.finance_write(uuid, text, jsonb, uuid) set schema finance;
alter function finance.finance_write(uuid, text, jsonb, uuid) rename to write_core;
revoke execute on function finance.write_core(uuid, text, jsonb, uuid) from public, anon, authenticated, service_role;

create function public.finance_write(p_workspace uuid, p_action text, p_input jsonb, p_request uuid)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  position public.organization_position := finance.require_position(p_workspace);
  recorded uuid;
begin
  if position = 'OWNER' and p_action in ('APPROVE', 'SELF_APPROVE', 'REJECT', 'DUES_CREATE', 'DUES_PAYMENT') then
    raise exception 'Aksi ini hanya tersedia di workspace organisasi.';
  end if;
  recorded := finance.write_core(p_workspace, p_action, p_input, p_request);

  if position = 'OWNER' and p_action = 'TRANSACTION_SUBMIT' then
    update finance.transactions
    set status = 'APPROVED', approved_by = auth.uid(), approved_at = statement_timestamp(), personal_record = true
    where workspace_id = p_workspace and id = recorded and status = 'PENDING';
    if found then
      insert into finance.audit (workspace_id, entity_id, action, actor_id)
      values (p_workspace, recorded, 'PERSONAL_RECORD', auth.uid());
    end if;
  end if;
  return recorded;
end;
$$;

revoke execute on function public.finance_write(uuid, text, jsonb, uuid) from public, anon, authenticated, service_role;
grant execute on function public.finance_write(uuid, text, jsonb, uuid) to authenticated;
