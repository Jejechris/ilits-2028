import { describe, expect, it } from "vitest";
import { organizationPositions } from "./organization-positions";
import {
  can,
  canAccessFinancePosition,
  canManageEventPosition,
  canManagePosition,
  extractItsUsername,
  isItsEmail,
  isOrgAdminPosition,
  manageablePositions,
  normalizeItsIdentifier,
  positionLabels,
  type Membership,
  type OrganizationPosition,
  type Permission,
} from "./policy";

describe("domain email ITS", () => {
  it.each(["demo@student.its.ac.id", "DEMO@STUDENT.ITS.AC.ID"])("menerima %s", (email) => {
    expect(isItsEmail(email)).toBe(true);
  });

  it.each(["demo@example.test", "demo@student.its.ac.id.example.test", "x@y@student.its.ac.id", " @student.its.ac.id"])(
    "menolak %s",
    (email) => expect(isItsEmail(email)).toBe(false),
  );
});

describe("normalisasi identifier dan ekstraksi username ITS", () => {
  it("mengubah NRP dan username valid menjadi email @student.its.ac.id terstandar", () => {
    expect(normalizeItsIdentifier("5025261204")).toBe("5025261204@student.its.ac.id");
    expect(normalizeItsIdentifier("  5025261204  ")).toBe("5025261204@student.its.ac.id");
    expect(normalizeItsIdentifier("Jesen.Sonbai_28")).toBe("jesen.sonbai_28@student.its.ac.id");
    expect(normalizeItsIdentifier("5025261204@STUDENT.ITS.AC.ID")).toBe("5025261204@student.its.ac.id");
    expect(normalizeItsIdentifier("  DEMO@STUDENT.ITS.AC.ID ")).toBe("demo@student.its.ac.id");
  });

  it.each([
    "",
    "   ",
    "a",
    "5025261204@gmail.com",
    "demo@its.ac.id",
    "demo@student.its.ac.id.example.test",
    "a@b@student.its.ac.id",
    "@student.its.ac.id",
    "5025 261204",
    "5025/261204",
    "user<script>",
    "panitia$2028",
  ])("menolak identifier tidak valid atau non-ITS: %s", (raw) => {
    expect(normalizeItsIdentifier(raw)).toBeNull();
  });

  it("mengekstrak username (NRP) dari email ITS secara konsisten", () => {
    expect(extractItsUsername("5025261204@student.its.ac.id")).toBe("5025261204");
    expect(extractItsUsername("  DEMO.User@STUDENT.ITS.AC.ID  ")).toBe("demo.user");
    expect(extractItsUsername("5025261204")).toBe("5025261204");
    expect(extractItsUsername("")).toBe("");
  });
});

describe("hierarki jabatan dan helper akses", () => {
  it("menyediakan label untuk seluruh 8 jabatan organisasi dan OWNER", () => {
    expect(positionLabels).toEqual({
      PO: "Project Officer",
      BPH: "BPH",
      KADIV: "Kadiv",
      WAKADIV: "Wakadiv",
      KASUBDIV: "Kasubdiv",
      WAKASUBDIV: "Wakasubdiv",
      STAFF_AHLI: "Staff Ahli",
      STAFF: "Staff",
      OWNER: "Pemilik",
    });
  });

  it("mengelompokkan admin organisasi, akses keuangan, dan pengelola event secara tepat", () => {
    const admins: OrganizationPosition[] = ["PO", "BPH", "KADIV", "WAKADIV"];
    const subHeads: OrganizationPosition[] = ["KASUBDIV", "WAKASUBDIV"];
    const staffTier: OrganizationPosition[] = ["STAFF_AHLI", "STAFF"];

    for (const pos of admins) {
      expect(isOrgAdminPosition(pos)).toBe(true);
      expect(canManageEventPosition(pos)).toBe(true);
      expect(canAccessFinancePosition(pos)).toBe(true);
    }

    for (const pos of subHeads) {
      expect(isOrgAdminPosition(pos)).toBe(false);
      expect(canManageEventPosition(pos)).toBe(true);
      expect(canAccessFinancePosition(pos)).toBe(true);
    }

    for (const pos of staffTier) {
      expect(isOrgAdminPosition(pos)).toBe(false);
      expect(canManageEventPosition(pos)).toBe(false);
      expect(canAccessFinancePosition(pos)).toBe(false);
    }

    expect(isOrgAdminPosition("OWNER")).toBe(false);
    expect(canManageEventPosition("OWNER")).toBe(false);
    expect(canAccessFinancePosition("OWNER")).toBe(true);
  });

  it("menegakkan hierarki pengelolaan anggota (PO -> BPH -> KADIV/WAKADIV -> bawahannya)", () => {
    expect(manageablePositions("PO")).toEqual([
      "PO",
      "BPH",
      "KADIV",
      "WAKADIV",
      "KASUBDIV",
      "WAKASUBDIV",
      "STAFF_AHLI",
      "STAFF",
    ]);
    expect(manageablePositions("BPH")).toEqual([
      "KADIV",
      "WAKADIV",
      "KASUBDIV",
      "WAKASUBDIV",
      "STAFF_AHLI",
      "STAFF",
    ]);
    expect(manageablePositions("KADIV")).toEqual(["KASUBDIV", "WAKASUBDIV", "STAFF_AHLI", "STAFF"]);
    expect(manageablePositions("WAKADIV")).toEqual(["KASUBDIV", "WAKASUBDIV", "STAFF_AHLI", "STAFF"]);
    expect(manageablePositions("KASUBDIV")).toEqual([]);
    expect(manageablePositions("WAKASUBDIV")).toEqual([]);
    expect(manageablePositions("STAFF_AHLI")).toEqual([]);
    expect(manageablePositions("STAFF")).toEqual([]);
    expect(manageablePositions("OWNER")).toEqual([]);

    for (const target of organizationPositions) {
      expect(canManagePosition("PO", target)).toBe(true);
      expect(canManagePosition("BPH", target)).toBe(target !== "PO" && target !== "BPH");
      expect(canManagePosition("KADIV", target)).toBe(!isOrgAdminPosition(target));
      expect(canManagePosition("WAKADIV", target)).toBe(!isOrgAdminPosition(target));
      expect(canManagePosition("KASUBDIV", target)).toBe(false);
      expect(canManagePosition("WAKASUBDIV", target)).toBe(false);
      expect(canManagePosition("STAFF_AHLI", target)).toBe(false);
      expect(canManagePosition("STAFF", target)).toBe(false);
      expect(canManagePosition("OWNER", target)).toBe(false);
    }
  });
});

describe("akses workspace", () => {
  const mkOrg = (position: OrganizationPosition): Membership => ({
    workspaceId: "a",
    kind: "ORGANISASI",
    role: isOrgAdminPosition(position) ? "ADMIN" : "MEMBER",
    position,
  });

  const po = mkOrg("PO");
  const bph = mkOrg("BPH");
  const kadiv = mkOrg("KADIV");
  const wakadiv = mkOrg("WAKADIV");
  const kasubdiv = mkOrg("KASUBDIV");
  const wakasubdiv = mkOrg("WAKASUBDIV");
  const staffAhli = mkOrg("STAFF_AHLI");
  const staff = mkOrg("STAFF");

  const financeAndHandoffPerms: Permission[] = [
    "finance.summary",
    "finance.detail",
    "finance.submit",
    "handoff.export",
    "event.manage",
  ];

  const adminOnlyPerms: Permission[] = [
    "workspace.manage",
    "finance.configure",
    "finance.approve",
    "docs.manage",
    "ops.delete",
  ];

  const universalReadPerms: Permission[] = [
    "workspace.read",
    "docs.read",
    "feed.read",
    "feed.ack",
    "ops.read",
    "copilot.ask",
  ];

  it("membatasi akses berdasarkan keanggotaan workspace", () => {
    expect(can(undefined, "a", "workspace.read")).toBe(false);
    expect(can(po, "b", "workspace.read")).toBe(false);
    expect(can(staff, "a", "workspace.read")).toBe(true);
  });

  it("memblokir total STAFF_AHLI dan STAFF dari Keuangan, Estafet, dan Event Manage", () => {
    for (const member of [staffAhli, staff]) {
      for (const perm of financeAndHandoffPerms) {
        expect(can(member, "a", perm)).toBe(false);
      }
      for (const perm of adminOnlyPerms) {
        expect(can(member, "a", perm)).toBe(false);
      }
      for (const perm of universalReadPerms) {
        expect(can(member, "a", perm)).toBe(true);
      }
    }

    expect(can(staffAhli, "a", "feed.post")).toBe(true);
    expect(can(staffAhli, "a", "ops.write")).toBe(true);
    expect(can(staff, "a", "feed.post")).toBe(false);
    expect(can(staff, "a", "ops.write")).toBe(false);
  });

  it("memberi KASUBDIV dan WAKASUBDIV akses keuangan, estafet, dan event tanpa hak approval/admin", () => {
    for (const member of [kasubdiv, wakasubdiv]) {
      for (const perm of universalReadPerms) {
        expect(can(member, "a", perm)).toBe(true);
      }
      expect(can(member, "a", "feed.post")).toBe(true);
      expect(can(member, "a", "ops.write")).toBe(true);
      for (const perm of financeAndHandoffPerms) {
        expect(can(member, "a", perm)).toBe(true);
      }
      for (const perm of adminOnlyPerms) {
        expect(can(member, "a", perm)).toBe(false);
      }
    }
  });

  it("memberi PO, BPH, KADIV, dan WAKADIV seluruh izin organisasi termasuk approval dan kelola workspace", () => {
    const allOrgPerms: Permission[] = [
      ...universalReadPerms,
      "feed.post",
      "ops.write",
      ...financeAndHandoffPerms,
      ...adminOnlyPerms,
    ];
    for (const member of [po, bph, kadiv, wakadiv]) {
      for (const perm of allOrgPerms) {
        expect(can(member, "a", perm)).toBe(true);
      }
    }
  });

  it("menolak kombinasi role dan jabatan yang tidak konsisten", () => {
    expect(can({ ...po, role: "MEMBER" }, "a", "workspace.read")).toBe(false);
    expect(can({ ...bph, role: "MEMBER" }, "a", "finance.summary")).toBe(false);
    expect(can({ ...kadiv, role: "MEMBER" }, "a", "workspace.manage")).toBe(false);
    expect(can({ ...wakadiv, role: "MEMBER" }, "a", "finance.approve")).toBe(false);
    expect(can({ ...kasubdiv, role: "ADMIN" }, "a", "finance.summary")).toBe(false);
    expect(can({ ...wakasubdiv, role: "ADMIN" }, "a", "event.manage")).toBe(false);
    expect(can({ ...staffAhli, role: "ADMIN" }, "a", "finance.approve")).toBe(false);
    expect(can({ ...staff, role: "ADMIN" }, "a", "finance.approve")).toBe(false);
  });

  it("memisahkan pemilik personal dari admin organisasi", () => {
    const owner: Membership = { workspaceId: "p", kind: "PERSONAL", role: "ADMIN", position: "OWNER" };
    expect(can(owner, "p", "workspace.read")).toBe(true);
    expect(can(owner, "p", "finance.summary")).toBe(true);
    expect(can(owner, "p", "finance.detail")).toBe(true);
    expect(can(owner, "p", "finance.configure")).toBe(true);
    expect(can(owner, "p", "finance.submit")).toBe(true);
    expect(can(owner, "p", "finance.approve")).toBe(false);
    expect(can(owner, "p", "workspace.manage")).toBe(false);
    expect(can(owner, "p", "docs.read")).toBe(false);
    expect(can(owner, "p", "feed.read")).toBe(false);
    expect(can(owner, "p", "feed.ack")).toBe(false);
    expect(can(owner, "p", "ops.read")).toBe(false);
    expect(can(owner, "p", "handoff.export")).toBe(false);
    expect(can(owner, "p", "event.manage")).toBe(false);
    expect(can(owner, "p", "copilot.ask")).toBe(false);
    expect(can({ ...owner, kind: "ORGANISASI" }, "p", "finance.submit")).toBe(false);
  });
});
