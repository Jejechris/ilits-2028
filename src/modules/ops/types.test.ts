import { describe, expect, it } from "vitest";
import {
  computeAssistanceQuorum,
  computeDelegationOverQuota,
  computeOpsMetrics,
  getNextDeliverableStatus,
  getNextPermitStage,
  isValidGoogleDriveUrl,
  isValidGoogleMapsUrl,
  isValidProofUrl,
  isValidQuizOrDocUrl,
  needsLteAvCheck,
  parseStudyProgramsInput,
  type OpsOverview,
} from "./types";

describe("ops domain helpers", () => {
  it("memajukan tahap perizinan secara berurutan hingga TERBIT", () => {
    expect(getNextPermitStage("DRAFT")).toBe("PARAF_PO");
    expect(getNextPermitStage("PARAF_PO")).toBe("DIRMAWA");
    expect(getNextPermitStage("DIRMAWA")).toBe("DEKANAT");
    expect(getNextPermitStage("DEKANAT")).toBe("TERBIT");
    expect(getNextPermitStage("TERBIT")).toBeNull();
  });

  it("memajukan status deliverables sponsor hingga SELESAI", () => {
    expect(getNextDeliverableStatus("BELUM")).toBe("PROSES");
    expect(getNextDeliverableStatus("PROSES")).toBe("SELESAI");
    expect(getNextDeliverableStatus("SELESAI")).toBeNull();
  });

  it("memvalidasi tautan Google Drive/Docs dan Canva sesuai kebijakan non-duplikasi storage", () => {
    expect(isValidGoogleDriveUrl("")).toBe(true);
    expect(isValidGoogleDriveUrl("https://drive.google.com/drive/folders/abc1234567")).toBe(true);
    expect(isValidGoogleDriveUrl("https://docs.google.com/document/d/abc1234567/edit")).toBe(true);
    expect(isValidGoogleDriveUrl("https://canva.com/design/abc")).toBe(false);
    expect(isValidGoogleDriveUrl("http://drive.google.com/insecure")).toBe(false);

    expect(isValidProofUrl("https://www.canva.com/design/DAG123/view")).toBe(true);
    expect(isValidProofUrl("https://drive.google.com/file/d/abc1234567/view")).toBe(true);
    expect(isValidProofUrl("https://evil.example.com/file")).toBe(false);
  });

  it("menolak tautan dengan spasi, baris baru, pipe, atau karakter berbahaya", () => {
    expect(isValidGoogleDriveUrl("https://drive.google.com/file/d/abc 123/view")).toBe(false);
    expect(isValidGoogleDriveUrl("https://drive.google.com/file/d/abc\n123/view")).toBe(false);
    expect(isValidGoogleDriveUrl("https://drive.google.com/file/d/abc123/view\n")).toBe(false);
    expect(isValidGoogleDriveUrl("https://drive.google.com/file/d/abc|123/view")).toBe(false);
    expect(isValidGoogleDriveUrl("https://drive.google.com/file/d/<script>/view")).toBe(false);
    expect(isValidGoogleDriveUrl('https://drive.google.com/file/d/abc"123/view')).toBe(false);
    expect(isValidGoogleDriveUrl("https://drive.google.com/file/d/abc'123/view")).toBe(false);
    expect(isValidGoogleDriveUrl("https://drive.google.com.evil.com/file/d/abc123/view")).toBe(false);
    expect(isValidGoogleDriveUrl("https://evil.com@drive.google.com/file/d/abc123/view")).toBe(false);

    expect(isValidProofUrl("https://www.canva.com/design/DAG 123/view")).toBe(false);
    expect(isValidProofUrl("https://www.canva.com/design/DAG123\r\n/view")).toBe(false);
    expect(isValidProofUrl("https://www.canva.com/design/DAG123|evil/view")).toBe(false);
    expect(isValidProofUrl("https://docs.google.com/document/d/abc>def/edit")).toBe(false);
  });

  it("menghitung metrik kesiapan lintas Forda, Perizinan, dan Sponsor", () => {
    const overview: OpsOverview = {
      forda: [
        {
          id: "f1",
          region_name: "Forda Malang",
          coordinator: "Raka",
          school_permit_status: "APPROVED",
          target_participants: 200,
          confirmed_participants: 180,
          subsidy_status: "APPROVED",
          drive_url: null,
          note: null,
          updated_by: "senna",
          updated_at: "2026-12-26T00:00:00Z",
        },
        {
          id: "f2",
          region_name: "Forda Kediri",
          coordinator: "Dina",
          school_permit_status: "IN_PROGRESS",
          target_participants: 150,
          confirmed_participants: 90,
          subsidy_status: "PROPOSED",
          drive_url: null,
          note: null,
          updated_by: "senna",
          updated_at: "2026-12-26T00:00:00Z",
        },
      ],
      permits: [
        {
          id: "p1",
          sub_event_id: null,
          sub_event: null,
          unit_name: "HMTC / Tower 2",
          title: "Peminjaman ruang briefing",
          pic_name: "Budi",
          stage: "TERBIT",
          target_date: "2027-01-05",
          doc_url: null,
          note: null,
          updated_by: "senna",
          updated_at: "2026-12-26T00:00:00Z",
        },
      ],
      sponsors: [
        {
          id: "s1",
          sponsor_name: "PT Nusantara Tech",
          tier_label: "Gold",
          obligation: "Logo backdrop utama",
          pic_name: "Lina",
          due_date: "2027-01-08",
          status: "SELESAI",
          proof_url: "https://www.canva.com/design/DAG123/view",
          note: null,
          updated_by: "senna",
          updated_at: "2026-12-26T00:00:00Z",
        },
      ],
      sub_events: [],
    };

    expect(computeOpsMetrics(overview)).toEqual({
      fordaTotal: 2,
      fordaReady: 1,
      fordaTargetParticipants: 350,
      fordaConfirmedParticipants: 270,
      permitsTotal: 1,
      permitsIssued: 1,
      permitsInProgress: 0,
      sponsorsTotal: 1,
      sponsorsDone: 1,
      readinessPercent: 75,
    });
  });

  it("memverifikasi kuorum wajib asistensi HMD/BEM-F (minimal 1 Staffli + 5 PIC lintas sub-event)", () => {
    expect(
      computeAssistanceQuorum({
        staffli_joined: true,
        pic_pr_joined: true,
        pic_odl_joined: true,
        pic_tcp_joined: true,
        pic_spep_joined: true,
        pic_sf_joined: true,
      }),
    ).toEqual({ quorumMet: true, joinedPicCount: 5, missingRoles: [] });

    expect(
      computeAssistanceQuorum({
        staffli_joined: false,
        pic_pr_joined: true,
        pic_odl_joined: true,
        pic_tcp_joined: false,
        pic_spep_joined: true,
        pic_sf_joined: true,
      }),
    ).toEqual({
      quorumMet: false,
      joinedPicCount: 4,
      missingRoles: ["Staff Ahli", "PIC TCP"],
    });
  });

  it("memvalidasi tautan Google Maps titik kumpul, bank soal Pre/Post-Test, dan parser daftar prodi (Migrasi 32)", () => {
    expect(isValidGoogleMapsUrl("")).toBe(true);
    expect(isValidGoogleMapsUrl("https://maps.app.goo.gl/DemoTower2ITS")).toBe(true);
    expect(isValidGoogleMapsUrl("https://www.google.com/maps/place/ITS+Surabaya")).toBe(true);
    expect(isValidGoogleMapsUrl("https://maps.google.com/?q=-7.282,112.794")).toBe(true);
    expect(isValidGoogleMapsUrl("http://maps.app.goo.gl/insecure")).toBe(false);
    expect(isValidGoogleMapsUrl("https://evil.example/maps")).toBe(false);

    expect(isValidQuizOrDocUrl("https://docs.google.com/forms/d/e/1DemoQuiz/viewform")).toBe(true);
    expect(isValidQuizOrDocUrl("https://forms.gle/DemoQuizShort")).toBe(true);
    expect(isValidQuizOrDocUrl("https://app.wooclap.com/ILITS28ODL")).toBe(true);
    expect(isValidQuizOrDocUrl("https://evil.example/quiz")).toBe(false);

    expect(
      parseStudyProgramsInput("S1 Teknik Informatika, S1 RKA; S1 Teknik Informatika\nS1 RPL"),
    ).toEqual(["S1 Teknik Informatika", "S1 RKA", "S1 RPL"]);
  });

  it("mendeteksi kebutuhan cek AV LTE pada ruangan Fiksasi dan Over-Quota delegasi HMD (Migrasi 34)", () => {
    expect(needsLteAvCheck({ survey_status: "FIKSASI", av_checked_by_lte: false })).toBe(true);
    expect(needsLteAvCheck({ survey_status: "FIKSASI", av_checked_by_lte: true })).toBe(false);
    expect(needsLteAvCheck({ survey_status: "TERSURVEY", av_checked_by_lte: false })).toBe(false);

    expect(computeDelegationOverQuota(7, 7)).toEqual({
      isOverQuota: false,
      excessCount: 0,
      quota: 7,
      confirmed: 7,
    });
    expect(computeDelegationOverQuota(7, 10)).toEqual({
      isOverQuota: true,
      excessCount: 3,
      quota: 7,
      confirmed: 10,
    });
    expect(computeDelegationOverQuota(2, 5)).toEqual({
      isOverQuota: true,
      excessCount: 3,
      quota: 2,
      confirmed: 5,
    });
  });
});
