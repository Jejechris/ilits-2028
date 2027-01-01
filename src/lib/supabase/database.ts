import type { CommandTrack, HeadcountQuota } from "@/modules/access/org-blueprint";
import type { Membership, OrganizationPosition, OrgUnitType, Position, WorkspaceKind } from "@/modules/access/policy";
import type { WorkspaceInvite } from "@/modules/access/roster-csv";
import type { DocResource } from "@/modules/docs/types";
import type { EventCommand, EventDetail, VipTracker } from "@/modules/events/types";
import type { FeedItem, FeedKind, GlobalFeedResponse } from "@/modules/feed/types";
import type { DisbursementListResponse, FinanceAction, FinanceDetail, Summary } from "@/modules/finance/types";
import type { HandoffSnapshot, OpsEntity, OpsOverview } from "@/modules/ops/types";
import type {
  MeetingAvailabilityMatrixResponse,
  MeetingsListResponse,
} from "@/modules/meetings/types";
import type { RecruitmentOverviewResponse } from "@/modules/recruitment/types";
import type { OrgDirectoryUnit, RequestNotifyContext, ServiceRequestsListResponse } from "@/modules/requests/types";
import type { CommandTimelineResponse, OrgMilestoneItem, OrgPerformanceReport } from "@/modules/timeline/types";

export interface WorkspaceHighlights {
  latest_global_announcement: {
    id: string;
    title: string;
    kind: FeedKind;
    author: string;
    created_at: string;
    ack_count: number;
    acknowledged_by_me: boolean;
  } | null;
  global_announcements_count: number;
  requests_mine_active: number;
  requests_inbox_pending: number;
  requests_org_active: number;
}

export interface ProfileSummary {
  id: string;
  email: string;
  username: string;
  full_name: string | null;
  password_configured: boolean;
}

export interface AccessibleWorkspaceItem {
  workspace_id: string;
  name: string;
  kind: WorkspaceKind;
  unit_type: OrgUnitType | null;
  command_track?: CommandTrack;
  headcount_quota?: HeadcountQuota;
  headcount_quota_total?: number;
  parent_workspace_id: string | null;
  parent_name: string | null;
  role: Membership["role"];
  position: Position;
  sub_event_id: string | null;
  inherited: boolean;
  can_create_child: boolean;
  member_count: number;
  sub_event_count: number;
  child_count: number;
  can_access_finance: boolean;
  balance: string | null;
  pending_finance_count: number;
  pending_progress_count: number;
  stations_total: number;
  stations_ready: number;
  tasks_total: number;
  tasks_avg_progress: number;
}

export interface WorkspaceChildSummary {
  id: string;
  name: string;
  unit_type: OrgUnitType;
  member_count: number;
  sub_event_count: number;
  child_count: number;
  can_access_finance: boolean;
  balance: string | null;
  pending_finance_count: number;
  pending_progress_count: number;
  tasks_avg_progress: number;
}

export interface WorkspaceSwitcherItem {
  id: string;
  name: string;
  unit_type: OrgUnitType | null;
  command_track?: CommandTrack;
  headcount_quota?: HeadcountQuota;
  headcount_quota_total?: number;
  parent_workspace_id: string | null;
  position: Position;
}

export interface WorkspaceContextData {
  workspace_id: string;
  name: string;
  kind: WorkspaceKind;
  unit_type: OrgUnitType | null;
  command_track?: CommandTrack;
  headcount_quota?: HeadcountQuota;
  headcount_quota_total?: number;
  parent_workspace_id: string | null;
  parent_name: string | null;
  executive_workspace_id: string | null;
  executive_name: string | null;
  role: Membership["role"];
  position: Position;
  sub_event_id: string | null;
  inherited: boolean;
  user_email: string;
  user_username: string;
  user_full_name: string | null;
  password_configured: boolean;
  can_create_child: boolean;
  children: WorkspaceChildSummary[];
  switcher: WorkspaceSwitcherItem[];
}

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          full_name: string | null;
          password_set_at: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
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
        Row: {
          id: string;
          name: string;
          kind: WorkspaceKind;
          unit_type: OrgUnitType | null;
          parent_workspace_id: string | null;
          created_at: string;
        };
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
      profile_self: { Args: Record<never, never>; Returns: ProfileSummary };
      profile_complete_setup: {
        Args: { p_full_name: string; p_mark_password?: boolean };
        Returns: ProfileSummary;
      };
      workspace_list_accessible: {
        Args: Record<never, never>;
        Returns: {
          profile: ProfileSummary;
          highlights?: WorkspaceHighlights;
          workspaces: AccessibleWorkspaceItem[];
        };
      };
      workspace_context: {
        Args: { p_workspace: string };
        Returns: WorkspaceContextData | null;
      };
      workspace_unit_create: {
        Args: { p_parent_workspace: string; p_name: string; p_unit_type: OrgUnitType };
        Returns: string;
      };
      workspace_unit_rename: {
        Args: { p_workspace: string; p_name: string };
        Returns: string;
      };
      workspace_update_structure: {
        Args: {
          p_workspace: string;
          p_command_track?: string | null;
          p_headcount_quota?: Record<string, number> | null;
        };
        Returns: {
          id: string;
          command_track: CommandTrack;
          headcount_quota: HeadcountQuota;
          headcount_quota_total: number;
        };
      };
      docs_list: { Args: { p_workspace: string; p_sub_event?: string | null }; Returns: DocResource[] };
      docs_save: { Args: { p_workspace: string; p_input: Record<string, string | null> }; Returns: string };
      feed_list: { Args: { p_workspace: string; p_sub_event?: string | null; p_limit?: number }; Returns: FeedItem[] };
      feed_global_list: { Args: { p_limit?: number }; Returns: GlobalFeedResponse };
      feed_create: { Args: { p_workspace: string; p_input: Record<string, string | boolean | null>; p_request: string }; Returns: string };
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
      feed_acknowledge_global: {
        Args: { p_item: string; p_pos_label?: string | null };
        Returns: { feed_item_id: string; user_id: string; pos_label: string | null; acknowledged_at: string };
      };
      org_directory_units: {
        Args: Record<never, never>;
        Returns: OrgDirectoryUnit[];
      };
      service_requests_list: {
        Args: { p_scope?: string; p_status?: string | null; p_target_workspace?: string | null; p_request_kind?: string | null };
        Returns: ServiceRequestsListResponse;
      };
      service_request_create: {
        Args: { p_input: Record<string, unknown> };
        Returns: string;
      };
      service_request_transition: {
        Args: {
          p_request_id: string;
          p_action: string;
          p_note?: string | null;
          p_deliverable_url?: string | null;
          p_meta?: Record<string, unknown> | null;
        };
        Returns: string;
      };
      service_request_notify_context: {
        Args: { p_request_id: string };
        Returns: RequestNotifyContext | null;
      };
      service_request_record_wa: {
        Args: { p_request_id: string; p_status: string; p_detail: string };
        Returns: undefined;
      };
      meetings_list: {
        Args: { p_limit?: number };
        Returns: MeetingsListResponse;
      };
      meeting_create: {
        Args: { p_input: Record<string, unknown> };
        Returns: { id: string; checkin_code: string };
      };
      meeting_checkin: {
        Args: { p_code: string; p_note?: string | null };
        Returns: { meeting_id: string; title: string; checked_in_at: string };
      };
      meeting_update: {
        Args: { p_meeting_id: string; p_input: Record<string, unknown> };
        Returns: string;
      };
      meeting_availability_matrix: {
        Args: { p_workspace?: string | null };
        Returns: MeetingAvailabilityMatrixResponse;
      };
      meeting_availability_save: {
        Args: { p_workspace: string; p_slots: Array<{ day_of_week: number; hour_slot: number; status: string }> };
        Returns: number;
      };
      org_command_timeline: {
        Args: Record<never, never>;
        Returns: CommandTimelineResponse;
      };
      org_milestones_list: {
        Args: { p_track?: string | null };
        Returns: OrgMilestoneItem[];
      };
      org_milestone_save: {
        Args: { p_input: Record<string, unknown> };
        Returns: string;
      };
      org_performance_report: {
        Args: Record<never, never>;
        Returns: OrgPerformanceReport;
      };
      recruitment_overview: {
        Args: { p_workspace?: string | null };
        Returns: RecruitmentOverviewResponse;
      };
      recruitment_candidate_save: {
        Args: { p_input: Record<string, unknown> };
        Returns: string;
      };
      recruitment_lgd_code_save: {
        Args: { p_input: Record<string, unknown> };
        Returns: string;
      };
      staff_evaluation_save: {
        Args: { p_input: Record<string, unknown> };
        Returns: string;
      };
      ops_overview: { Args: { p_workspace: string }; Returns: OpsOverview };
      ops_save: {
        Args: { p_workspace: string; p_entity: OpsEntity; p_input: Record<string, string | number | null> };
        Returns: string;
      };
      ops_venue_save: {
        Args: { p_workspace: string; p_input: Record<string, unknown> };
        Returns: string;
      };
      ops_assistance_save: {
        Args: { p_workspace: string; p_input: Record<string, unknown> };
        Returns: string;
      };
      handoff_snapshot: { Args: { p_workspace: string }; Returns: HandoffSnapshot };
      event_hub_detail: { Args: { p_workspace: string; p_event: string }; Returns: EventDetail };
      event_hub_write: {
        Args: {
          p_workspace: string; p_event: string; p_command: EventCommand;
          p_input: Record<string, unknown>; p_request: string;
        };
        Returns: string;
      };
      event_kpi_save: { Args: { p_workspace: string; p_event: string; p_input: Record<string, unknown> }; Returns: string };
      event_qc_save: { Args: { p_workspace: string; p_event: string; p_input: Record<string, unknown> }; Returns: string };
      event_field_zone_save: { Args: { p_workspace: string; p_event: string; p_input: Record<string, unknown> }; Returns: string };
      event_mobilization_save: { Args: { p_workspace: string; p_event: string; p_input: Record<string, unknown> }; Returns: string };
      event_playbook_save: { Args: { p_workspace: string; p_event: string; p_input: Record<string, unknown> }; Returns: string };
      vip_list: { Args: { p_workspace: string; p_sub_event: string }; Returns: VipTracker[] };
      vip_save: { Args: { p_workspace: string; p_sub_event: string; p_input: Record<string, string | null> }; Returns: string };
      workspace_personal_create: { Args: { p_name: string }; Returns: string };
      workspace_sub_event_create: { Args: { p_workspace: string; p_name: string }; Returns: string };
      workspace_roster: {
        Args: { p_workspace: string };
        Returns: Array<{
          id: string; email: string | null; full_name: string | null; role: Membership["role"];
          position: OrganizationPosition; sub_event_id: string | null; verified: boolean;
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
          p_rows: Array<{ email: string; full_name?: string | null; position: OrganizationPosition; sub_event_id: string | null }>;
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
      finance_disbursement_list: { Args: { p_workspace: string }; Returns: DisbursementListResponse };
      finance_disbursement_save: { Args: { p_workspace: string; p_input: Record<string, unknown> }; Returns: string };
    };
  };
}
