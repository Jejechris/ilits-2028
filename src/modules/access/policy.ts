export type OrganizationPosition = "KADIV" | "WAKADIV" | "STAFF_AHLI" | "STAFF";
export type Position = OrganizationPosition | "OWNER";
export type WorkspaceKind = "ORGANISASI" | "PERSONAL";

export interface Membership {
  workspaceId: string;
  kind: WorkspaceKind;
  role: "ADMIN" | "MEMBER";
  position: Position;
}

type Permission =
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
  | "copilot.ask";

export const positionLabels: Record<Position, string> = {
  KADIV: "Kadiv",
  WAKADIV: "Wakadiv",
  STAFF_AHLI: "Staff Ahli",
  STAFF: "Staff",
  OWNER: "Pemilik",
};

export function isItsEmail(email: string): boolean {
  return /^[^@\s]+@student\.its\.ac\.id$/i.test(email);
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

  const admin = membership.position === "KADIV" || membership.position === "WAKADIV";
  if (membership.role !== (admin ? "ADMIN" : "MEMBER")) return false;

  switch (permission) {
    case "workspace.read":
    case "finance.summary":
    case "docs.read":
    case "feed.read":
    case "feed.ack":
    case "ops.read":
    case "copilot.ask":
      return true;
    case "finance.detail":
    case "finance.submit":
    case "feed.post":
    case "ops.write":
    case "handoff.export":
      return admin || membership.position === "STAFF_AHLI";
    case "workspace.manage":
    case "finance.configure":
    case "finance.approve":
    case "docs.manage":
    case "ops.delete":
      return admin;
  }
}
