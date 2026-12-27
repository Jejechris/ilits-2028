import type { Membership, OrganizationPosition, WorkspaceKind } from "@/modules/access/policy";
import type { WorkspaceInvite } from "@/modules/access/roster-csv";
import type { DocResource } from "@/modules/docs/types";
import type { EventCommand, EventDetail, VipTracker } from "@/modules/events/types";
import type { FeedItem } from "@/modules/feed/types";
import type { FinanceAction, FinanceDetail, Summary } from "@/modules/finance/types";
import type { HandoffSnapshot, OpsEntity, OpsOverview } from "@/modules/ops/types";

export interface Database {
  public: {
    Tables: {
      workspace_members: {
        Row: {
          workspace_id: string; user_id: string; role: Membership["role"]; position: Membership["position"];
          workspace_kind: WorkspaceKind; sub_event_id: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [{
          foreignKeyName: "workspace_members_workspace_id_fkey";
          columns: ["workspace_id", "workspace_kind"];
          isOneToOne: false;
          referencedRelation: "workspaces";
          referencedColumns: ["id", "kind"];
        }];
      };
      workspaces: {
        Row: { id: string; name: string; kind: WorkspaceKind; created_at: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      event_sub_events: {
        Row: { id: string; workspace_id: string; workspace_kind: WorkspaceKind; name: string; event_date: string | null; created_at: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: Record<never, never>;
    Functions: {
      docs_list: { Args: { p_workspace: string; p_sub_event?: string | null }; Returns: DocResource[] };
      docs_save: { Args: { p_workspace: string; p_input: Record<string, string | null> }; Returns: string };
      feed_list: { Args: { p_workspace: string; p_sub_event?: string | null; p_limit?: number }; Returns: FeedItem[] };
      feed_create: { Args: { p_workspace: string; p_input: Record<string, string | null>; p_request: string }; Returns: string };
      feed_record_delivery: {
        Args: {
          p_workspace: string; p_item: string; p_channel: string;
          p_target: string; p_status: string; p_detail?: string | null;
        };
        Returns: string;
      };
      feed_acknowledge: {
        Args: { p_workspace: string; p_item: string; p_pos_label?: string | null };
        Returns: { feed_item_id: string; user_id: string; pos_label: string | null; acknowledged_at: string };
      };
      ops_overview: { Args: { p_workspace: string }; Returns: OpsOverview };
      ops_save: {
        Args: { p_workspace: string; p_entity: OpsEntity; p_input: Record<string, string | number | null> };
        Returns: string;
      };
      handoff_snapshot: { Args: { p_workspace: string }; Returns: HandoffSnapshot };
      event_hub_detail: { Args: { p_workspace: string; p_event: string }; Returns: EventDetail };
      event_hub_write: {
        Args: {
          p_workspace: string; p_event: string; p_command: EventCommand;
          p_input: Record<string, string | boolean | number>; p_request: string;
        };
        Returns: string;
      };
      vip_list: { Args: { p_workspace: string; p_sub_event: string }; Returns: VipTracker[] };
      vip_save: { Args: { p_workspace: string; p_sub_event: string; p_input: Record<string, string | null> }; Returns: string };
      workspace_personal_create: { Args: { p_name: string }; Returns: string };
      workspace_sub_event_create: { Args: { p_workspace: string; p_name: string }; Returns: string };
      workspace_roster: {
        Args: { p_workspace: string };
        Returns: Array<{
          id: string; email: string | null; role: Membership["role"]; position: OrganizationPosition;
          sub_event_id: string | null; verified: boolean;
        }>;
      };
      workspace_member_write: {
        Args: {
          p_workspace: string; p_member: string | null; p_email: string | null;
          p_position: OrganizationPosition | null; p_sub_event: string | null; p_remove: boolean;
        };
        Returns: string;
      };
      workspace_claim_invites: { Args: Record<never, never>; Returns: number };
      workspace_executive_overview: {
        Args: Record<never, never>;
        Returns: Array<{
          workspace_id: string;
          can_access_finance: boolean;
          balance: string | null;
          pending_finance_count: number;
          pending_progress_count: number;
          stations_total: number;
          stations_ready: number;
          tasks_total: number;
          tasks_avg_progress: number;
        }>;
      };
      workspace_invites_list: { Args: { p_workspace: string }; Returns: WorkspaceInvite[] };
      workspace_invites_bulk_save: {
        Args: {
          p_workspace: string;
          p_rows: Array<{ email: string; position: OrganizationPosition; sub_event_id: string | null }>;
        };
        Returns: {
          activated: number;
          queued: number;
          skipped: number;
          rejected: Array<{ row: number; email: string; reason: string }>;
        };
      };
      workspace_invite_revoke: { Args: { p_workspace: string; p_invite: string }; Returns: string };
      finance_summary: { Args: { p_workspace: string }; Returns: Summary };
      finance_detail: { Args: { p_workspace: string; p_page?: number }; Returns: FinanceDetail };
      finance_write: {
        Args: { p_workspace: string; p_action: FinanceAction; p_input: Record<string, string | string[]>; p_request: string };
        Returns: string;
      };
    };
  };
}
