create schema event_ops;
revoke all on schema event_ops from public, anon, authenticated;

create type event_ops.progress_status as enum ('PENDING', 'APPROVED', 'REJECTED');

create table event_ops.stations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  sub_event_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  location text check (char_length(location) <= 180),
  ready boolean not null default false,
  checked_at timestamptz,
  checked_by uuid references public.profiles(id),
  check ((checked_at is null) = (checked_by is null)),
  unique (workspace_id, sub_event_id, id),
  foreign key (workspace_id, sub_event_id) references public.event_sub_events (workspace_id, id)
);
create unique index event_station_name on event_ops.stations (sub_event_id, lower(name));

create table event_ops.rundown (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  sub_event_id uuid not null,
  station_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  starts_at timestamptz not null check (isfinite(starts_at)),
  ends_at timestamptz check (isfinite(ends_at) and ends_at > starts_at),
  note text check (char_length(note) <= 500),
  foreign key (workspace_id, sub_event_id) references public.event_sub_events (workspace_id, id),
  foreign key (workspace_id, sub_event_id, station_id) references event_ops.stations (workspace_id, sub_event_id, id)
);
create index event_rundown_time on event_ops.rundown (sub_event_id, starts_at, id);

create table event_ops.tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  sub_event_id uuid not null,
  station_id uuid,
  owner_id uuid not null references public.profiles(id),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  progress smallint not null default 0 check (progress between 0 and 100),
  unique (workspace_id, sub_event_id, id),
  foreign key (workspace_id, sub_event_id) references public.event_sub_events (workspace_id, id),
  foreign key (workspace_id, sub_event_id, station_id) references event_ops.stations (workspace_id, sub_event_id, id)
);
create index event_tasks_scope on event_ops.tasks (sub_event_id, title, id);

create table event_ops.progress_updates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  sub_event_id uuid not null,
  task_id uuid not null,
  previous_progress smallint not null check (previous_progress between 0 and 100),
  progress smallint not null check (progress between 0 and 100 and progress <> previous_progress),
  status event_ops.progress_status not null default 'PENDING',
  proposed_by uuid not null references public.profiles(id),
  proposed_at timestamptz not null default statement_timestamp(),
  note text check (char_length(note) <= 500),
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 500),
  check (
    (status = 'PENDING' and reviewed_by is null and reviewed_at is null and review_note is null)
    or (status in ('APPROVED', 'REJECTED') and reviewed_by is not null and reviewed_at is not null
      and (status <> 'REJECTED' or nullif(btrim(review_note), '') is not null))
  ),
  foreign key (workspace_id, sub_event_id, task_id) references event_ops.tasks (workspace_id, sub_event_id, id)
);
create unique index event_progress_one_pending on event_ops.progress_updates (task_id) where status = 'PENDING';
create index event_progress_task_history on event_ops.progress_updates (task_id, proposed_at desc, id desc);

create table event_ops.requests (
  sub_event_id uuid not null references public.event_sub_events(id),
  actor_id uuid not null references public.profiles(id),
  request_id uuid not null,
  command text not null,
  input jsonb not null,
  result uuid not null,
  primary key (sub_event_id, actor_id, request_id)
);

alter table event_ops.stations enable row level security;
alter table event_ops.rundown enable row level security;
alter table event_ops.tasks enable row level security;
alter table event_ops.progress_updates enable row level security;
alter table event_ops.requests enable row level security;
