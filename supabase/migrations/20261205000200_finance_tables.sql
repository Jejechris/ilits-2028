create schema finance;
revoke all on schema finance from public, anon, authenticated;

create type finance.entry_kind as enum ('INCOME', 'EXPENSE', 'SETORAN');
create type finance.entry_status as enum ('PENDING', 'APPROVED', 'REJECTED', 'VOID');
create domain finance.money_amount as numeric
  check (value between 0.01 and 9999999999999.99 and scale(value) <= 2);

create table finance.categories (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  name text not null check (char_length(name) between 1 and 120),
  kind finance.entry_kind not null,
  archived_at timestamptz,
  unique (workspace_id, id, kind)
);

create unique index finance_categories_name_idx on finance.categories (workspace_id, kind, lower(name));

create table finance.category_details (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references finance.categories(id),
  name text not null check (char_length(name) between 1 and 120),
  archived_at timestamptz,
  unique (category_id, id)
);

create unique index finance_category_details_name_idx on finance.category_details (category_id, lower(name));

create table finance.budgets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  category_id uuid not null,
  kind finance.entry_kind not null check (kind in ('EXPENSE', 'SETORAN')),
  name text not null check (char_length(name) between 1 and 120),
  start_day date not null,
  end_day date not null check (end_day >= start_day),
  amount finance.money_amount not null,
  archived_at timestamptz,
  check (isfinite(start_day) and isfinite(end_day)),
  foreign key (workspace_id, category_id, kind) references finance.categories (workspace_id, id, kind)
);

create index finance_budgets_period_idx on finance.budgets (workspace_id, category_id, start_day, end_day);

create table finance.goals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  name text not null check (char_length(name) between 1 and 120),
  amount finance.money_amount not null,
  target_day date check (isfinite(target_day)),
  unique (workspace_id, id)
);

create table finance.dues (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  category_id uuid not null,
  kind finance.entry_kind not null default 'INCOME' check (kind = 'INCOME'),
  name text not null check (char_length(name) between 1 and 120),
  amount finance.money_amount not null,
  due_day date check (isfinite(due_day)),
  unique (workspace_id, id, category_id),
  foreign key (workspace_id, category_id, kind) references finance.categories (workspace_id, id, kind)
);

create table finance.dues_shares (
  dues_id uuid not null references finance.dues(id),
  member_id uuid not null references public.profiles(id),
  primary key (dues_id, member_id)
);

create table finance.transactions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  category_id uuid not null,
  detail_id uuid,
  goal_id uuid,
  dues_id uuid,
  member_id uuid,
  kind finance.entry_kind not null,
  amount finance.money_amount not null,
  day date not null check (isfinite(day)),
  note text not null check (char_length(note) between 1 and 500),
  status finance.entry_status not null default 'PENDING',
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default statement_timestamp(),
  approved_by uuid references public.profiles(id),
  approved_at timestamptz,
  self_approved boolean not null default false,
  check (
    (status in ('PENDING', 'REJECTED') and approved_by is null and approved_at is null and not self_approved)
    or (status in ('APPROVED', 'VOID') and approved_by is not null and approved_at is not null
      and self_approved = (approved_by = created_by)
      and (not self_approved or approved_at >= created_at + interval '24 hours'))
  ),
  check (goal_id is null or kind = 'SETORAN'),
  check ((dues_id is null and member_id is null) or (dues_id is not null and member_id is not null and kind = 'INCOME')),
  foreign key (workspace_id, category_id, kind) references finance.categories (workspace_id, id, kind),
  foreign key (category_id, detail_id) references finance.category_details (category_id, id),
  foreign key (workspace_id, goal_id) references finance.goals (workspace_id, id),
  foreign key (workspace_id, dues_id, category_id) references finance.dues (workspace_id, id, category_id),
  foreign key (dues_id, member_id) references finance.dues_shares (dues_id, member_id)
);

create unique index finance_one_active_dues_payment on finance.transactions (dues_id, member_id)
  where dues_id is not null and status in ('PENDING', 'APPROVED');
create index finance_transactions_workspace_idx on finance.transactions (workspace_id, day desc, created_at desc, id desc);
create index finance_transactions_realized_idx on finance.transactions (workspace_id, category_id, day)
  where status = 'APPROVED';

create table finance.audit (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id),
  entity_id uuid not null,
  action text not null,
  actor_id uuid not null references public.profiles(id),
  at timestamptz not null default statement_timestamp(),
  reason text check (char_length(reason) between 1 and 500),
  self_approved boolean not null default false check (self_approved = (action = 'SELF_APPROVE')),
  metadata jsonb not null default '{}'::jsonb
);

create index finance_audit_entity_idx on finance.audit (entity_id, id);

create table finance.requests (
  workspace_id uuid not null references public.workspaces(id),
  actor_id uuid not null references public.profiles(id),
  request_id uuid not null,
  action text not null,
  input jsonb not null,
  result uuid not null,
  primary key (workspace_id, actor_id, request_id)
);

-- Semua tabel ini hanya diakses melalui RPC yang memeriksa sesi dan workspace.
alter table finance.categories enable row level security;
alter table finance.category_details enable row level security;
alter table finance.budgets enable row level security;
alter table finance.goals enable row level security;
alter table finance.dues enable row level security;
alter table finance.dues_shares enable row level security;
alter table finance.transactions enable row level security;
alter table finance.audit enable row level security;
alter table finance.requests enable row level security;
