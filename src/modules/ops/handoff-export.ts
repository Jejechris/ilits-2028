import { positionLabels } from "../access/policy";
import { feedKindLabels } from "../feed/types";
import {
  assistanceStatusLabels,
  computeDelegationOverQuota,
  deliverableStatusLabels,
  fordaPermitLabels,
  needsLteAvCheck,
  permitStageLabels,
  responsivenessStatusLabels,
  stakeholderConfirmationLabels,
  stakeholderContactLabels,
  stakeholderRoleLabels,
  subsidyLabels,
  venueSubEventLabels,
  venueSurveyLabels,
  type HandoffSnapshot,
} from "./types";

function formatRupiah(raw: string): string {
  const numeric = Number(raw);
  if (!Number.isFinite(numeric)) return "Rp0";
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(numeric);
}

function formatWib(iso: string): string {
  try {
    return (
      new Intl.DateTimeFormat("id-ID", {
        dateStyle: "long",
        timeStyle: "short",
        timeZone: "Asia/Jakarta",
      }).format(new Date(iso)) + " WIB"
    );
  } catch {
    return iso;
  }
}

function sanitizeCell(value: string | null | undefined): string {
  if (!value) return "—";
  return value.replaceAll("|", "\\|").replace(/\r?\n/g, " ").trim() || "—";
}

/** Membuat nama berkas arsip estafet yang aman untuk Google Drive & sistem berkas Windows/macOS/Linux. */
export function buildHandoffFilename(
  workspaceName: string,
  ext: "md" | "json",
  now: Date = new Date(),
): string {
  const slug = workspaceName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "ilits-2028";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return `paket-estafet-ilits-${slug}-${parts}.${ext}`;
}

/** Menghasilkan dokumen Markdown siap-arsip "Paket Estafet ILITS 2029" dari snapshot read-only. */
export function buildHandoffMarkdown(snapshot: HandoffSnapshot): string {
  const lines: string[] = [];
  const positionText = positionLabels[snapshot.workspace.position] ?? snapshot.workspace.position;

  lines.push(`# Paket Estafet Operasional — ${snapshot.workspace.name}`);
  lines.push("");
  lines.push("> Dokumen memori institusional untuk serah terima kepanitiaan **INI LHO ITS! 2028 → 2029**.");
  lines.push("> Berkas asli tetap berada di Google Drive/Sheets/Canva; dokumen ini menghimpun tautan resmi, ringkasan audit kas, progres sub-event, serta status koordinasi.");
  lines.push("");
  lines.push(`- **Diarsipkan pada:** ${formatWib(snapshot.generated_at)}`);
  lines.push(`- **Disusun oleh:** \`${snapshot.workspace.generated_by}\` (${positionText})`);
  lines.push(`- **Total anggota terdaftar:** ${snapshot.members.total} panitia`);

  const positionBreakdown = Object.entries(snapshot.members.by_position)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([pos, count]) => `${pos}: ${count}`)
    .join(" · ");
  if (positionBreakdown) {
    lines.push(`- **Sebaran jabatan:** ${positionBreakdown}`);
  }
  lines.push("");

  // 1. Keuangan & Audit
  lines.push("## 1. Ringkasan Keuangan & Audit Terverifikasi");
  lines.push("");
  lines.push(`- **Total pemasukan (APPROVED):** ${formatRupiah(snapshot.finance.income)}`);
  lines.push(`- **Total keluar & alokasi simpanan (APPROVED):** ${formatRupiah(snapshot.finance.outgoing)}`);
  lines.push(`- **Saldo berjalan:** ${formatRupiah(snapshot.finance.balance)}`);
  const pendingTx = snapshot.finance.status_counts.PENDING ?? 0;
  const approvedTx = snapshot.finance.status_counts.APPROVED ?? 0;
  const rejectedTx = snapshot.finance.status_counts.REJECTED ?? 0;
  const voidTx = snapshot.finance.status_counts.VOID ?? 0;
  lines.push(`- **Status transaksi:** ${approvedTx} disetujui · ${pendingTx} menunggu · ${rejectedTx} ditolak · ${voidTx} VOID`);
  lines.push("");

  if (snapshot.finance.budgets.length > 0) {
    lines.push("### Realisasi Anggaran (RAB)");
    lines.push("");
    lines.push("| Anggaran | Kategori | Periode | Pagu | Realisasi | Status |");
    lines.push("| --- | --- | --- | ---: | ---: | --- |");
    for (const budget of snapshot.finance.budgets) {
      lines.push(
        `| ${sanitizeCell(budget.name)} | ${sanitizeCell(budget.category)} | ${budget.start_day} s.d. ${budget.end_day} | ${formatRupiah(budget.amount)} | ${formatRupiah(budget.realized)} | ${budget.archived ? "Diarsipkan" : "Aktif"} |`,
      );
    }
    lines.push("");
  }

  // 2. Sub-Event & Event Hub
  lines.push("## 2. Sub-Event & Kesiapan Lapangan");
  lines.push("");
  if (snapshot.sub_events.length === 0) {
    lines.push("_Belum ada sub-event tercatat di workspace ini._");
  } else {
    lines.push("| Sub-Event | Tanggal Acara | Pos Siap | Tugas Selesai | Rata-rata Progres | Rundown | VIP |");
    lines.push("| --- | --- | ---: | ---: | ---: | ---: | ---: |");
    for (const ev of snapshot.sub_events) {
      lines.push(
        `| ${sanitizeCell(ev.name)} | ${ev.event_date ?? "Belum diatur"} | ${ev.stations_ready}/${ev.stations_total} | ${ev.tasks_done}/${ev.tasks_total} | ${ev.avg_progress}% | ${ev.rundown_count} | ${ev.vip_count} |`,
      );
    }
  }
  lines.push("");

  // 3. Vault Dokumen
  lines.push("## 3. Vault Dokumen Resmi (Google Drive, Sheets & Canva)");
  lines.push("");
  if (snapshot.docs.length === 0) {
    lines.push("_Belum ada tautan dokumen resmi yang terhubung._");
  } else {
    lines.push("| Judul | Jenis | Cakupan | Tautan | Catatan |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const doc of snapshot.docs) {
      lines.push(
        `| ${sanitizeCell(doc.title)} | ${sanitizeCell(doc.kind)} | ${sanitizeCell(doc.sub_event ?? "Seluruh workspace")} | ${sanitizeCell(doc.url)} | ${sanitizeCell(doc.note)} |`,
      );
    }
  }
  lines.push("");

  // 4. Forda & Regional
  lines.push("## 4. Kesiapan Forda & Regional (Welcome / TOSN × Forda)");
  lines.push("");
  if (snapshot.ops.forda.length === 0) {
    lines.push("_Belum ada catatan kesiapan Forda / daerah._");
  } else {
    lines.push("| Daerah / Forda | Koordinator | Izin Sekolah | Peserta (Terkonfirmasi / Target) | Subsidi | Berkas Drive |");
    lines.push("| --- | --- | --- | ---: | --- | --- |");
    for (const f of snapshot.ops.forda) {
      lines.push(
        `| ${sanitizeCell(f.region_name)} | ${sanitizeCell(f.coordinator)} | ${fordaPermitLabels[f.school_permit_status]} | ${f.confirmed_participants}/${f.target_participants} | ${subsidyLabels[f.subsidy_status]} | ${sanitizeCell(f.drive_url)} |`,
      );
    }
  }
  lines.push("");

  // 5. Perizinan 39 HMD / Gedung
  lines.push("## 5. Tracker Perizinan 39 HMD, Departemen & Gedung");
  lines.push("");
  if (snapshot.ops.permits.length === 0) {
    lines.push("_Belum ada surat perizinan tercatat._");
  } else {
    lines.push("| Unit / HMD / Gedung | Perihal Surat | Sub-Event | PIC | Tahap | Target | Tautan |");
    lines.push("| --- | --- | --- | --- | --- | --- | --- |");
    for (const p of snapshot.ops.permits) {
      lines.push(
        `| ${sanitizeCell(p.unit_name)} | ${sanitizeCell(p.title)} | ${sanitizeCell(p.sub_event ?? "Umum")} | ${sanitizeCell(p.pic_name)} | ${permitStageLabels[p.stage]} | ${p.target_date ?? "—"} | ${sanitizeCell(p.doc_url)} |`,
      );
    }
  }
  lines.push("");

  // 6. Deliverables Sponsor
  lines.push("## 6. Deliverables Sponsor & Bukti Eksekusi");
  lines.push("");
  if (snapshot.ops.sponsors.length === 0) {
    lines.push("_Belum ada deliverables sponsorship tercatat._");
  } else {
    lines.push("| Sponsor | Paket / Tier | Kewajiban | PIC | Tenggat | Status | Kas Terhubung | Bukti |");
    lines.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
    for (const s of snapshot.ops.sponsors) {
      const txSummary = s.transaction_note
        ? `${sanitizeCell(s.transaction_note)}${s.transaction_amount ? ` (${formatRupiah(s.transaction_amount)})` : ""}${s.transaction_status ? ` · ${s.transaction_status}` : ""}`
        : "—";
      lines.push(
        `| ${sanitizeCell(s.sponsor_name)} | ${sanitizeCell(s.tier_label)} | ${sanitizeCell(s.obligation)} | ${sanitizeCell(s.pic_name)} | ${s.due_date ?? "—"} | ${deliverableStatusLabels[s.status]} | ${txSummary} | ${sanitizeCell(s.proof_url)} |`,
      );
    }
  }
  lines.push("");

  // 7. Matriks Alokasi Ruangan/Lab 39 Departemen & Asistensi Stakeholder
  const venues = snapshot.ops.venues ?? [];
  const stakeholders = snapshot.ops.stakeholders ?? [];
  const assistanceSessions = snapshot.ops.assistance_sessions ?? [];

  if (venues.length > 0 || stakeholders.length > 0 || assistanceSessions.length > 0) {
    lines.push("## 7. Matriks Ruangan/Lab Departemen & Asistensi Stakeholder HMD/BEM-F");
    lines.push("");

    if (venues.length > 0) {
      lines.push("### Alokasi Ruangan Utama/Cadangan, Serah-Terima AV SFS×LTE, Red Zone Lab, & TOA (40 Departemen)");
      lines.push("");
      lines.push("| Fakultas | Departemen & HMD | Prodi | Sub-Event | Ruang Utama / Cadangan | Kapasitas / Kloter | Prioritas 04.00 | Cek AV LTE & Mic | Lab / APD / TOA | Red Zone | Maps | Status Survei | SOP Lab |");
      lines.push("| --- | --- | --- | --- | --- | ---: | ---: | --- | --- | --- | --- | --- | --- |");
      for (const v of venues) {
        const deptLabel = v.hmd_name ? `${v.department_name} (${v.hmd_name})` : v.department_name;
        const prodiText = v.study_programs && v.study_programs.length > 0 ? v.study_programs.join(", ") : "—";
        const roomText = v.backup_room ? `${v.primary_room} / Cad: ${v.backup_room}` : v.primary_room;
        const capText = `${v.capacity} (maks ${v.max_group_capacity ?? 50}/kloter)`;
        const prioText = v.opening_priority_order ? `#${v.opening_priority_order}` : "—";
        const avText = v.av_checked_by_lte
          ? `Sudah Cek LTE (${v.mic_count ?? 2} mic)${v.av_check_notes ? ` · ${v.av_check_notes}` : ""}`
          : `Belum Dicek AV LTE (${v.mic_count ?? 2} mic)`;
        const flagsText = `Lab:${v.can_enter_lab ? "Ya" : "Tidak"}, APD:${v.requires_ppe ? "Ya" : "Tidak"}, TOA:${v.toa_available ? "Ada HMD" : "Perlu LTE"}`;
        lines.push(
          `| ${sanitizeCell(v.faculty_code)} | ${sanitizeCell(deptLabel)} | ${sanitizeCell(prodiText)} | ${venueSubEventLabels[v.sub_event_type]} | ${sanitizeCell(roomText)} | ${capText} | ${prioText} | ${sanitizeCell(avText)} | ${flagsText} | ${sanitizeCell(v.red_zone_notes)} | ${sanitizeCell(v.maps_url)} | ${venueSurveyLabels[v.survey_status]} | ${sanitizeCell(v.lab_sop_notes)} |`,
        );
      }
      lines.push("");
    }

    if (stakeholders.length > 0) {
      lines.push("### Direktori Stakeholder Resmi, Kuota Delegasi, & Kesiapan Materi ODL");
      lines.push("");
      lines.push("| Peran | Nama Lengkap & Gelar | Fakultas | Departemen / Lembaga | Status Kontak | Responsivitas & Penghubung | Delegasi (Hadir / Kuota) | Backup HMD | Surat Undangan | PPT Materi | Pre/Post-Test |");
      lines.push("| --- | --- | --- | --- | --- | --- | ---: | --- | --- | --- | --- |");
      for (const st of stakeholders) {
        const contactLabel = st.contact_status
          ? stakeholderContactLabels[st.contact_status]
          : stakeholderConfirmationLabels[st.confirmation_status];
        const respLabel = responsivenessStatusLabels[st.responsiveness_status ?? "RESPONSIF"];
        const respSummary = st.internal_connector_label ? `${respLabel} (${st.internal_connector_label})` : respLabel;
        const quotaEval = computeDelegationOverQuota(st.delegation_quota, st.confirmed_delegates_count);
        const delegationLabel = quotaEval.isOverQuota
          ? `${quotaEval.confirmed}/${quotaEval.quota} (Over-Quota +${quotaEval.excessCount})`
          : `${quotaEval.confirmed}/${quotaEval.quota}`;
        const quizLabel = st.quiz_ready
          ? `Siap${st.prepost_quiz_url ? ` (${sanitizeCell(st.prepost_quiz_url)})` : ""}`
          : st.prepost_quiz_url
            ? `Draf (${sanitizeCell(st.prepost_quiz_url)})`
            : "Belum";
        lines.push(
          `| ${stakeholderRoleLabels[st.role_type]} | ${sanitizeCell(st.full_name_with_title)} | ${sanitizeCell(st.faculty_code)} | ${sanitizeCell(st.department_or_org)} | ${contactLabel} | ${sanitizeCell(respSummary)} | ${delegationLabel} | ${st.backup_speaker_available ? "Tersedia" : "Belum"} | ${sanitizeCell(st.invitation_letter_url)} | ${sanitizeCell(st.material_ppt_url)} | ${quizLabel} |`,
        );
      }
      lines.push("");
    }

    if (assistanceSessions.length > 0) {
      lines.push("### Readiness Asistensi HMD / BEM-F");
      lines.push("");
      lines.push("| Lembaga | Fakultas | Mode | Status | Kuorum (1 Staffli + 5 PIC) | PPT Canva | Notulensi |");
      lines.push("| --- | --- | --- | --- | --- | --- | --- |");
      for (const a of assistanceSessions) {
        lines.push(
          `| ${sanitizeCell(a.organization_name)} | ${sanitizeCell(a.faculty_code)} | ${a.mode} | ${assistanceStatusLabels[a.status]} | ${a.quorum_met ? "Terpenuhi" : "Belum Lengkap"} | ${sanitizeCell(a.ppt_canva_url)} | ${sanitizeCell(a.minutes_doc_url)} |`,
        );
      }
      lines.push("");
    }
  }

  // 8. Ringkasan Feed & Konfirmasi Hari-H
  lines.push("## 8. Log Pengumuman & Konfirmasi Baca Pos Hari-H");
  lines.push("");
  lines.push(`- **Total pengumuman diterbitkan:** ${snapshot.feed.total_items}`);
  lines.push(`- **Total konfirmasi baca pos:** ${snapshot.feed.total_acks}`);
  if (snapshot.feed.recent.length > 0) {
    lines.push("");
    lines.push("| Waktu (WIB) | Jenis | Judul | Sub-Event | Konfirmasi Pos |");
    lines.push("| --- | --- | --- | --- | ---: |");
    for (const item of snapshot.feed.recent) {
      lines.push(
        `| ${formatWib(item.created_at)} | ${feedKindLabels[item.kind] ?? item.kind} | ${sanitizeCell(item.title)} | ${sanitizeCell(item.sub_event ?? "Seluruh workspace")} | ${item.ack_count} |`,
      );
    }
  }
  lines.push("");

  // 9. Ringkasan Request Lintas Divisi & Rapat Koordinasi
  const requestsSummary = snapshot.requests_summary;
  const meetingsSummary = snapshot.meetings_summary;
  const reqTotal = requestsSummary?.total_incoming ?? 0;
  const reqCompleted = requestsSummary?.completed_incoming ?? 0;
  const reqRevised = requestsSummary?.revised_incoming ?? 0;
  const reqPending = Math.max(0, reqTotal - reqCompleted);
  const reqRate = reqTotal > 0 ? Math.round((reqCompleted / reqTotal) * 100) : 0;
  const totalMeetings = meetingsSummary?.total_meetings ?? 0;
  const totalAttendances = meetingsSummary?.total_attendances ?? 0;

  lines.push("## 9. Ringkasan Request Lintas Divisi & Rapat Koordinasi");
  lines.push("");
  lines.push(
    `- **Request layanan lintas divisi (masuk):** ${reqTotal} total · ${reqCompleted} selesai${reqTotal > 0 ? ` (${reqRate}%)` : ""} · ${reqRevised} pernah direvisi`,
  );
  lines.push(`- **Rapat koordinasi tercatat:** ${totalMeetings} sesi rapat`);
  lines.push(`- **Total kehadiran rapat tercatat:** ${totalAttendances} kehadiran`);
  lines.push("");

  // 10. Daftar Tindak Lanjut Estafet
  const openItems: string[] = [];
  if (pendingTx > 0) openItems.push(`Selesaikan ${pendingTx} transaksi kas yang masih berstatus PENDING sebelum tutup buku LPJ.`);
  const unissuedPermits = snapshot.ops.permits.filter((item) => item.stage !== "TERBIT").length;
  if (unissuedPermits > 0) openItems.push(`Tindak lanjuti ${unissuedPermits} surat perizinan HMD/gedung yang belum berstatus Izin Terbit.`);
  const openSponsors = snapshot.ops.sponsors.filter((item) => item.status !== "SELESAI").length;
  if (openSponsors > 0) openItems.push(`Lengkapi bukti eksekusi untuk ${openSponsors} deliverables sponsor yang belum selesai.`);
  const unapprovedForda = snapshot.ops.forda.filter((item) => item.school_permit_status !== "APPROVED").length;
  if (unapprovedForda > 0) openItems.push(`Follow up izin sekolah pada ${unapprovedForda} Forda/daerah.`);
  const unfixedVenues = venues.filter((item) => item.survey_status !== "FIKSASI").length;
  if (unfixedVenues > 0) openItems.push(`Fiksasi survei lapangan pada ${unfixedVenues} ruangan/lab departemen yang belum final.`);
  const needToaVenues = venues.filter((item) => item.toa_available === false).length;
  if (needToaVenues > 0) openItems.push(`Ajukan request TOA ke OPR-LTE untuk ${needToaVenues} departemen yang tidak menyediakan TOA mandiri.`);
  const uncheckedAvVenues = venues.filter((item) => needsLteAvCheck(item)).length;
  if (uncheckedAvVenues > 0) {
    openItems.push(`Segera lakukan serah-terima & cek AV oleh OPR-LTE pada ${uncheckedAvVenues} ruangan Fiksasi yang belum dicek.`);
  }
  const escalationStakeholders = stakeholders.filter(
    (item) => item.responsiveness_status === "BUTUH_ESKALASI_INTERNAL",
  ).length;
  if (escalationStakeholders > 0) {
    openItems.push(`Aktifkan jalur penghubung internal untuk ${escalationStakeholders} stakeholder HMD/BEM-F/Dosen yang butuh eskalasi.`);
  }
  const overQuotaStakeholders = stakeholders.filter(
    (item) => computeDelegationOverQuota(item.delegation_quota, item.confirmed_delegates_count).isOverQuota,
  ).length;
  if (overQuotaStakeholders > 0) {
    openItems.push(`Koordinasikan konsumsi & kapasitas ruang SFS untuk ${overQuotaStakeholders} lembaga dengan delegasi Over-Quota.`);
  }
  const unreadyOdlSpeakers = stakeholders.filter(
    (item) => item.role_type === "DOSEN_ODL" && (!item.material_ppt_url || !item.quiz_ready),
  ).length;
  if (unreadyOdlSpeakers > 0) {
    openItems.push(`Lengkapi PPT materi dan bank soal Pre/Post-Test untuk ${unreadyOdlSpeakers} pemateri ODL.`);
  }
  const incompleteAssistance = assistanceSessions.filter((item) => item.status !== "SELESAI" || !item.quorum_met).length;
  if (incompleteAssistance > 0) openItems.push(`Tuntaskan ${incompleteAssistance} sesi asistensi HMD/BEM-F beserta kuorum 1 Staffli + 5 PIC.`);
  if (requestsSummary && reqPending > 0) {
    openItems.push(`Selesaikan ${reqPending} request layanan lintas divisi yang masih belum tuntas.`);
  }

  lines.push("## 10. Catatan Tindak Lanjut untuk Estafet 2029");
  lines.push("");
  if (openItems.length === 0) {
    lines.push("- Seluruh item audit kas, perizinan, sponsor, dan Forda sudah tuntas. Siap diarsipkan ke folder Google Drive LPJ resmi.");
  } else {
    for (const note of openItems) {
      lines.push(`- ${note}`);
    }
  }
  lines.push("");

  return lines.join("\n");
}
