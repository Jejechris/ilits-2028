-- Covering indexes untuk seluruh foreign key fase 0-5 agar lookup relasi,
-- join audit, dan pemeriksaan integritas referensial tetap cepat saat skala panitia membesar.
-- Murni DDL (CREATE INDEX IF NOT EXISTS), tidak mengubah struktur tabel maupun data apa pun.

-- docs_ops
create index if not exists docs_resources_created_by_idx
  on docs_ops.resources (created_by);

-- event_ops
create index if not exists event_progress_proposed_by_idx
  on event_ops.progress_updates (proposed_by);
create index if not exists event_progress_reviewed_by_idx
  on event_ops.progress_updates (reviewed_by);
create index if not exists event_progress_scope_task_idx
  on event_ops.progress_updates (workspace_id, sub_event_id, task_id);
create index if not exists event_requests_actor_id_idx
  on event_ops.requests (actor_id);
-- Indeks komposit ini sekaligus meng-cover FK (workspace_id, sub_event_id) dan (workspace_id, sub_event_id, station_id).
create index if not exists event_rundown_scope_station_idx
  on event_ops.rundown (workspace_id, sub_event_id, station_id);
create index if not exists event_stations_checked_by_idx
  on event_ops.stations (checked_by);
create index if not exists event_tasks_owner_id_idx
  on event_ops.tasks (owner_id);
create index if not exists event_tasks_scope_station_idx
  on event_ops.tasks (workspace_id, sub_event_id, station_id);
create index if not exists event_vip_updated_by_idx
  on event_ops.vip_trackers (updated_by);

-- feed_ops
create index if not exists feed_deliveries_workspace_id_idx
  on feed_ops.deliveries (workspace_id);
create index if not exists feed_items_author_id_idx
  on feed_ops.items (author_id);
create index if not exists feed_items_workspace_sub_event_idx
  on feed_ops.items (workspace_id, sub_event_id);
create index if not exists feed_requests_actor_id_idx
  on feed_ops.requests (actor_id);

-- finance
create index if not exists finance_audit_actor_id_idx
  on finance.audit (actor_id);
create index if not exists finance_audit_workspace_id_idx
  on finance.audit (workspace_id);
create index if not exists finance_budgets_workspace_category_kind_idx
  on finance.budgets (workspace_id, category_id, kind);
create index if not exists finance_dues_workspace_category_kind_idx
  on finance.dues (workspace_id, category_id, kind);
create index if not exists finance_dues_shares_member_id_idx
  on finance.dues_shares (member_id);
create index if not exists finance_requests_actor_id_idx
  on finance.requests (actor_id);
create index if not exists finance_transactions_approved_by_idx
  on finance.transactions (approved_by);
create index if not exists finance_transactions_category_detail_idx
  on finance.transactions (category_id, detail_id);
create index if not exists finance_transactions_created_by_idx
  on finance.transactions (created_by);
create index if not exists finance_transactions_dues_member_idx
  on finance.transactions (dues_id, member_id);
create index if not exists finance_transactions_workspace_category_kind_idx
  on finance.transactions (workspace_id, category_id, kind);
create index if not exists finance_transactions_workspace_dues_category_idx
  on finance.transactions (workspace_id, dues_id, category_id);
create index if not exists finance_transactions_workspace_goal_idx
  on finance.transactions (workspace_id, goal_id);

-- private & public
create index if not exists private_workspace_audit_workspace_id_idx
  on private.workspace_audit (workspace_id);
create index if not exists event_sub_events_workspace_kind_idx
  on public.event_sub_events (workspace_id, workspace_kind);
create index if not exists workspace_members_workspace_sub_event_idx
  on public.workspace_members (workspace_id, sub_event_id);
create index if not exists workspace_members_workspace_kind_idx
  on public.workspace_members (workspace_id, workspace_kind);
