import { describe, expect, it } from "vitest";
import { can, isItsEmail, type Membership } from "./policy";

describe("domain email ITS", () => {
  it.each(["demo@student.its.ac.id", "DEMO@STUDENT.ITS.AC.ID"])("menerima %s", (email) => {
    expect(isItsEmail(email)).toBe(true);
  });

  it.each(["demo@example.test", "demo@student.its.ac.id.example.test", "x@y@student.its.ac.id", " @student.its.ac.id"])(
    "menolak %s",
    (email) => expect(isItsEmail(email)).toBe(false),
  );
});

describe("akses workspace", () => {
  const admin: Membership = { workspaceId: "a", kind: "ORGANISASI", role: "ADMIN", position: "KADIV" };
  const deputy: Membership = { ...admin, position: "WAKADIV" };
  const staff: Membership = { workspaceId: "a", kind: "ORGANISASI", role: "MEMBER", position: "STAFF" };
  const expert: Membership = { ...staff, position: "STAFF_AHLI" };

  it("membatasi akses berdasarkan keanggotaan workspace", () => {
    expect(can(undefined, "a", "workspace.read")).toBe(false);
    expect(can(admin, "b", "workspace.read")).toBe(false);
    expect(can(staff, "a", "workspace.read")).toBe(true);
  });

  it("memberi Staff akses ringkasan, memisahkan detail dan pengajuan", () => {
    expect(can(staff, "a", "finance.summary")).toBe(true);
    expect(can(staff, "a", "finance.detail")).toBe(false);
    expect(can(staff, "a", "finance.submit")).toBe(false);
    expect(can(expert, "a", "finance.detail")).toBe(true);
    expect(can(expert, "a", "finance.submit")).toBe(true);
    expect(can(expert, "a", "finance.approve")).toBe(false);
  });

  it("memberi jabatan admin izin mengelola workspace dan memeriksa transaksi", () => {
    expect(can(admin, "a", "workspace.manage")).toBe(true);
    expect(can(deputy, "a", "finance.approve")).toBe(true);
    expect(can(expert, "a", "workspace.manage")).toBe(false);
  });

  it("menolak kombinasi ADMIN dan STAFF", () => {
    expect(can({ ...staff, role: "ADMIN" }, "a", "finance.approve")).toBe(false);
  });

  it("memisahkan pemilik personal dari admin organisasi", () => {
    const owner: Membership = { workspaceId: "p", kind: "PERSONAL", role: "ADMIN", position: "OWNER" };
    expect(can(owner, "p", "finance.configure")).toBe(true);
    expect(can(owner, "p", "finance.submit")).toBe(true);
    expect(can(owner, "p", "finance.approve")).toBe(false);
    expect(can(owner, "p", "workspace.manage")).toBe(false);
    expect(can(owner, "p", "docs.read")).toBe(false);
    expect(can(owner, "p", "feed.read")).toBe(false);
    expect(can(owner, "p", "feed.ack")).toBe(false);
    expect(can(owner, "p", "ops.read")).toBe(false);
    expect(can(owner, "p", "handoff.export")).toBe(false);
    expect(can(owner, "p", "copilot.ask")).toBe(false);
    expect(can({ ...owner, kind: "ORGANISASI" }, "p", "finance.submit")).toBe(false);
  });

  it("memetakan izin dokumen, pengumuman, koordinasi, estafet, dan AI copilot sesuai jabatan", () => {
    expect(can(staff, "a", "docs.read")).toBe(true);
    expect(can(staff, "a", "docs.manage")).toBe(false);
    expect(can(staff, "a", "feed.read")).toBe(true);
    expect(can(staff, "a", "feed.post")).toBe(false);
    expect(can(staff, "a", "feed.ack")).toBe(true);
    expect(can(staff, "a", "ops.read")).toBe(true);
    expect(can(staff, "a", "ops.write")).toBe(false);
    expect(can(staff, "a", "ops.delete")).toBe(false);
    expect(can(staff, "a", "handoff.export")).toBe(false);
    expect(can(staff, "a", "copilot.ask")).toBe(true);

    expect(can(expert, "a", "docs.manage")).toBe(false);
    expect(can(expert, "a", "feed.post")).toBe(true);
    expect(can(expert, "a", "feed.ack")).toBe(true);
    expect(can(expert, "a", "ops.write")).toBe(true);
    expect(can(expert, "a", "ops.delete")).toBe(false);
    expect(can(expert, "a", "handoff.export")).toBe(true);

    expect(can(admin, "a", "docs.manage")).toBe(true);
    expect(can(admin, "a", "ops.delete")).toBe(true);
    expect(can(admin, "a", "handoff.export")).toBe(true);
    expect(can(deputy, "a", "feed.post")).toBe(true);
    expect(can(deputy, "a", "ops.delete")).toBe(true);
  });
});
