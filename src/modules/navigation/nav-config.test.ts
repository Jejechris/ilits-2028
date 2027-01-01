import { describe, expect, it } from "vitest";
import {
  buildMobileBottomSlots,
  buildUnifiedNavGroups,
  extractWorkspaceIdFromPath,
  getFirstName,
  getInitials,
  isNavItemActive,
  pickPrimaryWorkspace,
  resolveHomeProfile,
} from "./nav-config";

describe("resolveHomeProfile — profil beranda berbasis jabatan", () => {
  it("mengelompokkan PO dan BPH sebagai EXECUTIVE", () => {
    expect(resolveHomeProfile(["PO"])).toBe("EXECUTIVE");
    expect(resolveHomeProfile(["BPH"])).toBe("EXECUTIVE");
    expect(resolveHomeProfile(["STAFF", "BPH"])).toBe("EXECUTIVE");
  });

  it("mengelompokkan KADIV, WAKADIV, KASUBDIV, WAKASUBDIV sebagai UNIT_LEADER", () => {
    expect(resolveHomeProfile(["KADIV"])).toBe("UNIT_LEADER");
    expect(resolveHomeProfile(["WAKADIV"])).toBe("UNIT_LEADER");
    expect(resolveHomeProfile(["KASUBDIV"])).toBe("UNIT_LEADER");
    expect(resolveHomeProfile(["WAKASUBDIV"])).toBe("UNIT_LEADER");
  });

  it("mengelompokkan STAFF, STAFF_AHLI, dan list kosong sebagai STAFF", () => {
    expect(resolveHomeProfile(["STAFF"])).toBe("STAFF");
    expect(resolveHomeProfile(["STAFF_AHLI"])).toBe("STAFF");
    expect(resolveHomeProfile(["STAFF_AHLI", "STAFF"])).toBe("STAFF");
    expect(resolveHomeProfile([])).toBe("STAFF");
  });
});

describe("buildUnifiedNavGroups — pengelompokan navigasi & isolasi RBAC", () => {
  const WS_ID = "11111111-1111-4111-8111-111111111111";

  it("menyembunyikan Keuangan dan Oprec & Penilaian sepenuhnya untuk STAFF", () => {
    const groups = buildUnifiedNavGroups({
      workspaceId: WS_ID,
      personal: false,
      canFinance: false,
      canRecruitment: false,
    });

    expect(groups.map((g) => g.label)).toEqual(["Utama", "Kerja Unit", "Koordinasi", "Komando"]);
    const allItems = groups.flatMap((g) => g.items);
    const ids = allItems.map((i) => i.id);
    const hrefs = allItems.map((i) => i.href);

    expect(ids).not.toContain("finance");
    expect(ids).not.toContain("recruitment");
    expect(hrefs.some((h) => h.includes("/finance"))).toBe(false);
    expect(hrefs.some((h) => h.includes("/recruitment"))).toBe(false);
    expect(ids).toEqual([
      "home",
      "unit-overview",
      "docs",
      "feed",
      "copilot",
      "announcements",
      "meetings",
      "requests",
      "ops",
      "timeline",
      "reports",
    ]);
  });

  it("menampilkan Oprec & Penilaian untuk STAFF_AHLI tetapi tetap memblokir Keuangan", () => {
    const groups = buildUnifiedNavGroups({
      workspaceId: WS_ID,
      personal: false,
      canFinance: false,
      canRecruitment: true,
    });

    const ids = groups.flatMap((g) => g.items).map((i) => i.id);
    expect(ids).toContain("recruitment");
    expect(ids).not.toContain("finance");
  });

  it("menampilkan seluruh modul termasuk Keuangan dan Oprec & Penilaian untuk Pimpinan/PO/BPH", () => {
    const groups = buildUnifiedNavGroups({
      workspaceId: WS_ID,
      personal: false,
      canFinance: true,
      canRecruitment: true,
    });

    const komando = groups.find((g) => g.id === "komando");
    expect(komando?.items.map((i) => i.label)).toEqual([
      "Koordinasi Ops",
      "Timeline",
      "Laporan",
      "Keuangan",
      "Oprec & Penilaian",
    ]);
  });

  it("menyederhanakan grup untuk workspace PERSONAL (tanpa Kerja Unit & Oprec)", () => {
    const groups = buildUnifiedNavGroups({
      workspaceId: WS_ID,
      personal: true,
      canFinance: true,
      canRecruitment: false,
    });

    expect(groups.map((g) => g.id)).toEqual(["utama", "koordinasi", "komando"]);
    const ids = groups.flatMap((g) => g.items).map((i) => i.id);
    expect(ids).toContain("finance");
    expect(ids).not.toContain("docs");
    expect(ids).not.toContain("ops");
    expect(ids).not.toContain("recruitment");
  });
});

describe("buildMobileBottomSlots & helper navigasi", () => {
  const WS_ID = "22222222-2222-4222-8222-222222222222";

  it("menghasilkan tepat 5 slot mobile bottom nav dengan fallback unit yang benar", () => {
    const slots = buildMobileBottomSlots({
      activeWorkspaceId: null,
      primaryWorkspaceId: WS_ID,
    });

    expect(slots).toHaveLength(5);
    expect(slots.map((s) => s.label)).toEqual(["Beranda", "Rapat QR", "Request", "Unitku", "Menu"]);
    expect(slots[3].href).toBe(`/workspace/${WS_ID}`);
    expect(slots[4].isSheetTrigger).toBe(true);
  });

  it("mengekstrak UUID unit dari pathname dan mengecualikan rute global tercadang", () => {
    expect(extractWorkspaceIdFromPath(`/workspace/${WS_ID}/ops`)).toBe(WS_ID);
    expect(extractWorkspaceIdFromPath("/workspace/announcements")).toBeNull();
    expect(extractWorkspaceIdFromPath("/workspace/meetings")).toBeNull();
    expect(extractWorkspaceIdFromPath("/workspace/requests")).toBeNull();
    expect(extractWorkspaceIdFromPath("/workspace/recruitment")).toBeNull();
    expect(extractWorkspaceIdFromPath("/workspace")).toBeNull();
  });

  it("menyorot Ringkasan Unit saat berada di halaman sub-event unit tersebut", () => {
    const groups = buildUnifiedNavGroups({
      workspaceId: WS_ID,
      canFinance: false,
      canRecruitment: false,
    });
    const unitItem = groups[0].items.find((i) => i.id === "unit-overview")!;
    expect(isNavItemActive(unitItem, `/workspace/${WS_ID}`)).toBe(true);
    expect(isNavItemActive(unitItem, `/workspace/${WS_ID}/events/abc`)).toBe(true);
    expect(isNavItemActive(unitItem, `/workspace/${WS_ID}/docs`)).toBe(false);
  });

  it("memilih unit utama memprioritaskan keanggotaan langsung lalu jabatan tertinggi", () => {
    const picked = pickPrimaryWorkspace([
      { name: "Pusat", inherited: true, position: "PO" },
      { name: "Sub-Divisi Safari", inherited: false, position: "KASUBDIV" },
      { name: "Divisi Acara", inherited: false, position: "KADIV" },
    ]);
    expect(picked?.name).toBe("Divisi Acara");
  });

  it("membentuk inisial & nama panggilan dengan aman", () => {
    expect(getInitials("Jesen Putra", "5025261001")).toBe("JP");
    expect(getInitials(null, "5025261001")).toBe("50");
    expect(getFirstName("Jesen Putra", "5025261001")).toBe("Jesen");
    expect(getFirstName("", "5025261001")).toBe("5025261001");
  });
});
