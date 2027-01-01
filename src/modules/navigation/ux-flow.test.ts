import { describe, expect, it } from "vitest";
import {
  isLetterKind,
  isTerminalRequestStatus,
  matchesRequestInboxTab,
  resolveEventHubView,
  validateRequestWizardStep,
} from "./ux-flow";

describe("matchesRequestInboxTab — klasifikasi 4 tab Inbox Request", () => {
  const myId = "user-1";
  const myUnits = new Set(["unit-bnm"]);

  const pendingToMyUnit = {
    status: "PENDING" as const,
    requester_id: "user-2",
    target_workspace_id: "unit-bnm",
    request_kind: "BRIEF_DESAIN" as const,
    can_approve: true,
  };

  const myActiveLetter = {
    status: "IN_PROGRESS" as const,
    requester_id: myId,
    target_workspace_id: "unit-sekretaris",
    request_kind: "PERSURATAN_BIROKRASI" as const,
  };

  const completedRequest = {
    status: "COMPLETED" as const,
    requester_id: myId,
    target_workspace_id: "unit-bnm",
    request_kind: "SPK_PANITIA" as const,
  };

  it("menempatkan request aktif ke unit saya pada tab Butuh Aksiku", () => {
    expect(matchesRequestInboxTab(pendingToMyUnit, "action_needed", myId, myUnits)).toBe(true);
    expect(matchesRequestInboxTab(myActiveLetter, "action_needed", myId, myUnits)).toBe(false);
    expect(matchesRequestInboxTab(completedRequest, "action_needed", myId, myUnits)).toBe(false);
  });

  it("memisahkan pengajuan aktif saya, Persuratan & SPK, dan Riwayat", () => {
    expect(matchesRequestInboxTab(myActiveLetter, "mine", myId, myUnits)).toBe(true);
    expect(matchesRequestInboxTab(completedRequest, "mine", myId, myUnits)).toBe(false);

    expect(matchesRequestInboxTab(myActiveLetter, "letters", myId, myUnits)).toBe(true);
    expect(matchesRequestInboxTab(completedRequest, "letters", myId, myUnits)).toBe(true);
    expect(matchesRequestInboxTab(pendingToMyUnit, "letters", myId, myUnits)).toBe(false);

    expect(matchesRequestInboxTab(completedRequest, "history", myId, myUnits)).toBe(true);
    expect(matchesRequestInboxTab(pendingToMyUnit, "history", myId, myUnits)).toBe(false);
    expect(isTerminalRequestStatus("REJECTED")).toBe(true);
    expect(isTerminalRequestStatus("APPROVED")).toBe(false);
    expect(isLetterKind("SPK_PANITIA")).toBe(true);
  });
});

describe("validateRequestWizardStep — validasi bertahap Wizard 3 Langkah", () => {
  const baseDraft = {
    targetWorkspaceId: "unit-1",
    title: "Poster Safari Faculty 2028",
    description: "Butuh ukuran IG Feed 4:5 dan banner cetak 3x1m",
    dueDate: "2027-01-10",
    targetEventDate: "2027-01-24",
    leadTimeBusinessDays: "10",
    briefUrl: "https://drive.google.com/file/d/abc123/view",
    draftDocUrl: "",
    signedDocUrl: "",
    sopChecklist: [
      { required: true, checked: true },
      { required: false, checked: false },
    ],
  };

  it("meloloskan seluruh 3 langkah bila data valid", () => {
    expect(validateRequestWizardStep(0, baseDraft)).toBeNull();
    expect(validateRequestWizardStep(1, baseDraft)).toBeNull();
    expect(validateRequestWizardStep(2, baseDraft)).toBeNull();
  });

  it("menolak langkah 1 tanpa unit tujuan", () => {
    expect(validateRequestWizardStep(0, { ...baseDraft, targetWorkspaceId: "" })).toMatch(/tujuan/i);
  });

  it("menolak langkah 2 jika judul terlalu pendek atau URL bukan Drive/Docs/Canva", () => {
    expect(validateRequestWizardStep(1, { ...baseDraft, title: "AB" })).toMatch(/Judul/i);
    expect(
      validateRequestWizardStep(1, { ...baseDraft, briefUrl: "https://evil.example/file.pdf" }),
    ).toMatch(/Google Drive/i);
  });

  it("menolak langkah 3 jika butir SOP wajib belum tercentang", () => {
    expect(
      validateRequestWizardStep(2, {
        ...baseDraft,
        sopChecklist: [{ required: true, checked: false }],
      }),
    ).toMatch(/SOP wajib/i);
  });
});

describe("resolveEventHubView — pemetaan 4 tab Field Mode & tautan lama", () => {
  it("menjadikan Rundown & Jukjuk sebagai tab default Hari-H", () => {
    expect(resolveEventHubView(undefined)).toEqual({ tab: "rundown", openPlaybook: false });
    expect(resolveEventHubView("rundown")).toEqual({ tab: "rundown", openPlaybook: false });
  });

  it("memetakan tautan lama zona/pos, progres/vip, kpi/qc, dan playbook secara mulus", () => {
    expect(resolveEventHubView("lapangan")).toEqual({ tab: "lapangan", openPlaybook: false });
    expect(resolveEventHubView("zona")).toEqual({ tab: "lapangan", openPlaybook: false });
    expect(resolveEventHubView("pos")).toEqual({ tab: "lapangan", openPlaybook: false });
    expect(resolveEventHubView("tugas")).toEqual({ tab: "tugas", openPlaybook: false });
    expect(resolveEventHubView("progres")).toEqual({ tab: "tugas", openPlaybook: false });
    expect(resolveEventHubView("vip")).toEqual({ tab: "tugas", openPlaybook: false });
    expect(resolveEventHubView("kpi")).toEqual({ tab: "kpi", openPlaybook: false });
    expect(resolveEventHubView("qc")).toEqual({ tab: "kpi", openPlaybook: false });
    expect(resolveEventHubView("playbook")).toEqual({ tab: "rundown", openPlaybook: true });
  });
});
