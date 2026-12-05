export type Position = "KADIV" | "WAKADIV" | "STAFF_AHLI" | "STAFF";

export interface Membership {
  workspaceId: string;
  role: "ADMIN" | "MEMBER";
  position: Position;
}

type Permission =
  | "workspace.read"
  | "workspace.manage"
  | "finance.summary"
  | "finance.detail"
  | "finance.submit"
  | "finance.approve";

export const positionLabels: Record<Position, string> = {
  KADIV: "Kadiv",
  WAKADIV: "Wakadiv",
  STAFF_AHLI: "Staff Ahli",
  STAFF: "Staff",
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
    case "finance.approve":
      return admin;
  }
}
