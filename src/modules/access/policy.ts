export type OrganizationPosition =
  | "PO"
  | "BPH"
  | "KADIV"
  | "WAKADIV"
  | "KASUBDIV"
  | "WAKASUBDIV"
  | "STAFF_AHLI"
  | "STAFF";
export type Position = OrganizationPosition | "OWNER";
export type WorkspaceKind = "ORGANISASI" | "PERSONAL";
export type OrgUnitType = "EXECUTIVE" | "DIVISION" | "SUB_DIVISION";

export const orgUnitLabels: Record<OrgUnitType, string> = {
  EXECUTIVE: "Pusat Eksekutif (PO & BPH)",
  DIVISION: "Divisi",
  SUB_DIVISION: "Sub-Divisi",
};

export const orgUnitShortLabels: Record<OrgUnitType, string> = {
  EXECUTIVE: "Eksekutif",
  DIVISION: "Divisi",
  SUB_DIVISION: "Sub-Divisi",
};

export interface Membership {
  workspaceId: string;
  kind: WorkspaceKind;
  role: "ADMIN" | "MEMBER";
  position: Position;
}

export type Permission =
  | "workspace.read"
  | "workspace.manage"
  | "finance.summary"
  | "finance.detail"
  | "finance.submit"
  | "finance.configure"
  | "finance.approve"
  | "docs.read"
  | "docs.manage"
  | "feed.read"
  | "feed.post"
  | "feed.ack"
  | "ops.read"
  | "ops.write"
  | "ops.delete"
  | "handoff.export"
  | "event.manage"
  | "copilot.ask";

const ORGANIZATION_POSITION_HIERARCHY: readonly OrganizationPosition[] = [
  "PO",
  "BPH",
  "KADIV",
  "WAKADIV",
  "KASUBDIV",
  "WAKASUBDIV",
  "STAFF_AHLI",
  "STAFF",
];

export const positionLabels: Record<Position, string> = {
  PO: "Project Officer",
  BPH: "BPH",
  KADIV: "Kadiv",
  WAKADIV: "Wakadiv",
  KASUBDIV: "Kasubdiv",
  WAKASUBDIV: "Wakasubdiv",
  STAFF_AHLI: "Staff Ahli",
  STAFF: "Staff",
  OWNER: "Pemilik",
};

export function isItsEmail(email: string): boolean {
  return /^[^@\s]+@student\.its\.ac\.id$/i.test(email);
}

/**
 * Mengubah input login berupa NRP/username (`5025261204`) atau email penuh
 * (`5025261204@student.its.ac.id`) menjadi email `@student.its.ac.id` terstandar.
 * Mengembalikan `null` apabila domain luar ITS atau format username tidak valid.
 */
export function normalizeItsIdentifier(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return null;
  if (cleaned.includes("@")) {
    return isItsEmail(cleaned) ? cleaned : null;
  }
  if (!/^[a-z0-9._+-]{2,64}$/i.test(cleaned)) return null;
  return `${cleaned}@student.its.ac.id`;
}

/** Mengambil username (NRP / prefix sebelum `@student.its.ac.id`) dari email ITS. */
export function extractItsUsername(email: string): string {
  return email.trim().toLowerCase().split("@")[0] ?? "";
}

export function isOrgAdminPosition(position: Position): boolean {
  return position === "PO" || position === "BPH" || position === "KADIV" || position === "WAKADIV";
}

export function canManageEventPosition(position: Position): boolean {
  return isOrgAdminPosition(position) || position === "KASUBDIV" || position === "WAKASUBDIV";
}

export function canAccessFinancePosition(position: Position): boolean {
  return position === "OWNER" || canManageEventPosition(position);
}

export function canManagePosition(actor: Position, target: OrganizationPosition): boolean {
  switch (actor) {
    case "PO":
      return true;
    case "BPH":
      return target !== "PO" && target !== "BPH";
    case "KADIV":
    case "WAKADIV":
      return !isOrgAdminPosition(target);
    default:
      return false;
  }
}

export function manageablePositions(actor: Position): OrganizationPosition[] {
  return ORGANIZATION_POSITION_HIERARCHY.filter((position) => canManagePosition(actor, position));
}

export function can(
  membership: Membership | undefined,
  workspaceId: string,
  permission: Permission,
): boolean {
  if (!membership || membership.workspaceId !== workspaceId) return false;
  if (membership.kind === "PERSONAL") {
    return membership.role === "ADMIN" && membership.position === "OWNER"
      && (
        permission === "workspace.read"
        || permission === "finance.summary"
        || permission === "finance.detail"
        || permission === "finance.submit"
        || permission === "finance.configure"
      );
  }
  if (membership.position === "OWNER") return false;

  const admin = isOrgAdminPosition(membership.position);
  if (membership.role !== (admin ? "ADMIN" : "MEMBER")) return false;

  switch (permission) {
    case "workspace.read":
    case "docs.read":
    case "feed.read":
    case "feed.ack":
    case "ops.read":
    case "copilot.ask":
      return true;
    case "feed.post":
    case "ops.write":
      return membership.position !== "STAFF";
    case "finance.summary":
    case "finance.detail":
    case "finance.submit":
    case "handoff.export":
    case "event.manage":
      return canManageEventPosition(membership.position);
    case "workspace.manage":
    case "finance.configure":
    case "finance.approve":
    case "docs.manage":
    case "ops.delete":
      return admin;
  }
}
