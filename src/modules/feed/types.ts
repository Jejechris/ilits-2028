import type { OrgUnitType, Position } from "@/modules/access/policy";

export type FeedKind =
  | "STATUS_UPDATE"
  | "DELAY_ALERT"
  | "WEATHER_PLAN_B"
  | "POS_CHECKIN"
  | "ANNOUNCEMENT";

export type FeedChannel = "WHATSAPP" | "TELEGRAM";
export type DeliveryStatus = "SKIPPED" | "SENT" | "FAILED";

export interface FeedDelivery {
  id: string;
  channel: FeedChannel;
  target: string;
  status: DeliveryStatus;
  detail: string | null;
  sent_at: string;
}

export interface FeedAcknowledgement {
  user_id: string;
  actor: string;
  pos_label: string | null;
  acknowledged_at: string;
}

export interface FeedItem {
  id: string;
  workspace_id: string;
  workspace_name?: string | null;
  unit_type?: OrgUnitType | null;
  is_global?: boolean;
  sub_event_id: string | null;
  sub_event: string | null;
  kind: FeedKind;
  title: string;
  body: string;
  author: string;
  created_at: string;
  deliveries: FeedDelivery[];
  acknowledgements?: FeedAcknowledgement[];
}

export interface GlobalFeedResponse {
  can_post_global: boolean;
  executive_workspaces: Array<{ id: string; name: string }>;
  postable_workspaces: Array<{
    id: string;
    name: string;
    unit_type: OrgUnitType | null;
    position: Position;
  }>;
  items: FeedItem[];
}

export interface FeedFanoutResult {
  channel: FeedChannel;
  target: string;
  status: DeliveryStatus;
  detail: string;
}

export const feedKindLabels: Record<FeedKind, string> = {
  STATUS_UPDATE: "Status",
  DELAY_ALERT: "Alert keterlambatan",
  WEATHER_PLAN_B: "Plan B cuaca",
  POS_CHECKIN: "Check-in pos",
  ANNOUNCEMENT: "Pengumuman",
};

export const feedKinds: FeedKind[] = [
  "ANNOUNCEMENT",
  "STATUS_UPDATE",
  "DELAY_ALERT",
  "WEATHER_PLAN_B",
  "POS_CHECKIN",
];
