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
  | "finance.approve";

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
      && permission !== "workspace.manage" && permission !== "finance.approve";
  }
  if (membership.position === "OWNER") return false;

  const admin = membership.position === "KADIV" || membership.position === "WAKADIV";
  if (membership.role !== (admin ? "ADMIN" : "MEMBER")) return false;

  switch (permission) {
    case "workspace.read":
    case "finance.summary":
      return true;
    case "finance.detail":
    case "finance.submit":
      return admin || membership.position === "STAFF_AHLI";
    case "workspace.manage":
    case "finance.configure":
    case "finance.approve":
      return admin;
  }
}
