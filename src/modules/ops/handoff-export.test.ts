import { describe, expect, it } from "vitest";
import { buildHandoffFilename, buildHandoffMarkdown } from "./handoff-export";
import type { HandoffSnapshot } from "./types";

const sampleSnapshot: HandoffSnapshot = {
  generated_at: "2026-12-26T10:30:00.000Z",
  workspace: {
    id: "00000000-0000-0000-0000-000000000001",
    name: "ILITS 2028 | Central Event",
    generated_by: "senna.its",
    position: "KADIV",
  },
  members: {
    total: 12,
    by_position: { KADIV: 1, WAKADIV: 1, STAFF_AHLI: 3, STAFF: 7 },
  },
  finance: {
    income: "15000000",
    outgoing: "4500000",
    balance: "10500000",
    status_counts: { APPROVED: 8, PENDING: 2, VOID: 1 },
    budgets: [
      {
        name: "RAB Produksi",
        category: "Logistik",
        start_day: "2026-12-01",
        end_day: "2027-01-31",
        amount: "10000000",
        realized: "4500000",
        archived: false,
      },
    ],
    categories: [{ name: "Sponsor", kind: "INCOME", approved_total: "15000000" }],
  },
  sub_events: [
    {
      id: "ev-1",
      name: "Open Campus",
      event_date: "2027-01-24",
      stations_total: 4,
      stations_ready: 3,
      tasks_total: 5,
      tasks_done: 4,
      avg_progress: 88,
      rundown_count: 10,
      vip_count: 2,
    },
  ],
  docs: [
    {
      title: "Master Drive | ILITS 2028",
      kind: "DRIVE_FOLDER",
      url: "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrSt",
      sub_event: null,
      note: "Folder utama",
    },
  ],
  ops: {
    forda: [
      {
        region_name: "Forda Surabaya",
        coordinator: "Alya",
        school_permit_status: "IN_PROGRESS",
        target_participants: 400,
        confirmed_participants: 320,
        subsidy_status: "APPROVED",
        drive_url: "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrSt",
        note: null,
      },
    ],
    permits: [
      {
        unit_name: "Teknik Informatika (HMTC)",
        title: "Peminjaman Gedung Tower 2",
        sub_event: "Open Campus",
        pic_name: "Nadia",
        stage: "DIRMAWA",
        target_date: "2027-01-12",
        doc_url: "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrSt/edit",
        note: null,
      },
    ],
    sponsors: [
      {
        sponsor_name: "Bank Kampus",
        tier_label: "Platinum",
        obligation: "3x ad-libs MC & logo photobooth",
        pic_name: "Rizky",
        due_date: "2027-01-20",
        status: "PROSES",
        proof_url: null,
        note: null,
      },
    ],
  },
  feed: {
    total_items: 6,
    total_acks: 18,
    recent: [
      {
        id: "feed-1",
        kind: "DELAY_ALERT",
        title: "Registrasi mundur 10 menit",
        sub_event: "Open Campus",
        created_at: "2026-12-26T08:00:00.000Z",
        ack_count: 5,
      },
    ],
  },
};

describe("handoff-export", () => {
  it("membuat nama berkas arsip yang bersih sesuai tanggal WIB", () => {
    const file = buildHandoffFilename("ILITS 2028 / Central Event!", "md", new Date("2026-12-26T18:00:00Z"));
    expect(file).toBe("paket-estafet-ilits-ilits-2028-central-event-2026-12-27.md");
  });

  it("menghasilkan Markdown Paket Estafet lengkap dengan tindak lanjut otomatis", () => {
    const md = buildHandoffMarkdown(sampleSnapshot);
    expect(md).toContain("# Paket Estafet Operasional — ILITS 2028 | Central Event");
    expect(md).toContain("## 1. Ringkasan Keuangan & Audit Terverifikasi");
    expect(md).toContain("10.500.000");
    expect(md).toContain("Master Drive \\| ILITS 2028");
    expect(md).toContain("Forda Surabaya");
    expect(md).toContain("Teknik Informatika (HMTC)");
    expect(md).toContain("Bank Kampus");
    expect(md).toContain("Registrasi mundur 10 menit");
    expect(md).toContain("Selesaikan 2 transaksi kas yang masih berstatus PENDING");
    expect(md).toContain("Tindak lanjuti 1 surat perizinan HMD/gedung");
    expect(md).toContain("Lengkapi bukti eksekusi untuk 1 deliverables sponsor");
    expect(md).toContain("Follow up izin sekolah pada 1 Forda/daerah");
  });

  it("menyanitasi karakter pipe dan baris baru pada seluruh kolom URL tabel Markdown", () => {
    const dirtySnapshot: HandoffSnapshot = {
      ...sampleSnapshot,
      docs: [
        {
          ...sampleSnapshot.docs[0],
          url: "https://drive.google.com/drive/folders/abc|def\ninjected",
        },
      ],
      ops: {
        forda: [
          {
            ...sampleSnapshot.ops.forda[0],
            drive_url: "https://drive.google.com/drive/folders/forda|1\r\nline2",
          },
        ],
        permits: [
          {
            ...sampleSnapshot.ops.permits[0],
            doc_url: "https://docs.google.com/document/d/permit|2\nline2",
          },
        ],
        sponsors: [
          {
            ...sampleSnapshot.ops.sponsors[0],
            proof_url: "https://www.canva.com/design/proof|3\nline2",
          },
        ],
      },
    };

    const md = buildHandoffMarkdown(dirtySnapshot);
    expect(md).toContain("https://drive.google.com/drive/folders/abc\\|def injected");
    expect(md).toContain("https://drive.google.com/drive/folders/forda\\|1 line2");
    expect(md).toContain("https://docs.google.com/document/d/permit\\|2 line2");
    expect(md).toContain("https://www.canva.com/design/proof\\|3 line2");
    expect(md).not.toContain("\ninjected");
    expect(md).not.toContain("\nline2");
  });

  it("menyertakan matriks ruangan/lab, direktori stakeholder, dan readiness asistensi ke Paket Estafet 2029", () => {
    const extendedSnapshot: HandoffSnapshot = {
      ...sampleSnapshot,
      ops: {
        ...sampleSnapshot.ops,
        venues: [
          {
            faculty_code: "FTEIC",
            department_name: "Teknik Informatika",
            hmd_name: "HMTC",
            study_programs: ["S1 Teknik Informatika", "S1 Rekayasa Kecerdasan Artifisial"],
            sub_event_type: "SAFARI_FACULTY",
            primary_room: "Lab RPL Tower 2",
            backup_room: "IF-105",
            capacity: 60,
            max_group_capacity: 30,
            can_enter_lab: true,
            requires_ppe: true,
            toa_available: false,
            maps_url: "https://maps.app.goo.gl/DemoTower2",
            red_zone_notes: "Ruang server Lt. 3 terlarang bagi non-warga departemen",
            lab_sop_notes: "Wajib sepatu tertutup",
            opening_priority_order: 1,
            av_checked_by_lte: false,
            mic_count: 3,
            survey_status: "FIKSASI",
          },
        ],
        stakeholders: [
          {
            role_type: "DOSEN_ODL",
            full_name_with_title: "Prof. Dr. Contoh Dekan, M.T.",
            faculty_code: "FTEIC",
            department_or_org: "Teknik Informatika",
            sub_event_type: "ODL",
            confirmation_status: "TERKONFIRMASI",
            contact_status: "KONFIRMASI_HADIR",
            invitation_letter_url: "https://drive.google.com/file/d/1DemoUndangan/view",
            material_ppt_url: null,
            backup_speaker_available: true,
            prepost_quiz_url: "https://app.wooclap.com/ILITSODL",
            quiz_ready: false,
            responsiveness_status: "BUTUH_ESKALASI_INTERNAL",
            internal_connector_label: "Staffli SF (warga HMTC)",
            delegation_quota: 7,
            confirmed_delegates_count: 10,
          },
        ],
        assistance_sessions: [
          {
            organization_name: "HMTC",
            faculty_code: "FTEIC",
            scheduled_at: "2027-01-05T12:00:00Z",
            mode: "OFFLINE",
            location_or_link: "Sekre HMTC",
            staffli_joined: true,
            pic_pr_joined: true,
            pic_odl_joined: true,
            pic_tcp_joined: true,
            pic_spep_joined: false,
            pic_sf_joined: true,
            quorum_met: false,
            ppt_canva_url: "https://www.canva.com/design/DAGAssist01/view",
            minutes_doc_url: "https://docs.google.com/document/d/1DemoMinutes01/edit",
            status: "TERJADWAL",
          },
        ],
      },
    };

    const md = buildHandoffMarkdown(extendedSnapshot);
    expect(md).toContain("## 7. Matriks Ruangan/Lab Departemen & Asistensi Stakeholder HMD/BEM-F");
    expect(md).toContain("Lab RPL Tower 2");
    expect(md).toContain("Teknik Informatika (HMTC)");
    expect(md).toContain("Ruang server Lt. 3 terlarang");
    expect(md).toContain("Prof. Dr. Contoh Dekan, M.T.");
    expect(md).toContain("Konfirmasi Hadir");
    expect(md).toContain("HMTC");
    expect(md).toContain("Belum Dicek AV LTE (3 mic)");
    expect(md).toContain("10/7 (Over-Quota +3)");
    expect(md).toContain("Butuh Eskalasi Internal (Staffli SF (warga HMTC))");
    expect(md).toContain("Segera lakukan serah-terima & cek AV oleh OPR-LTE pada 1 ruangan Fiksasi");
    expect(md).toContain("Aktifkan jalur penghubung internal untuk 1 stakeholder");
    expect(md).toContain("delegasi Over-Quota");
    expect(md).toContain("Ajukan request TOA ke OPR-LTE untuk 1 departemen");
    expect(md).toContain("Lengkapi PPT materi dan bank soal Pre/Post-Test untuk 1 pemateri ODL");
    expect(md).toContain("Tuntaskan 1 sesi asistensi HMD/BEM-F beserta kuorum 1 Staffli + 5 PIC");
  });
});
