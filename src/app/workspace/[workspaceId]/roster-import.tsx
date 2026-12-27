"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { canManagePosition, positionLabels, type Position } from "@/modules/access/policy";
import { buildRosterCsvTemplate, parseRosterCsv, type WorkspaceInvite } from "@/modules/access/roster-csv";

export function RosterImportPanel({
  workspaceId,
  events,
  initialInvites,
  actorPosition,
}: {
  workspaceId: string;
  events: Array<{ id: string; name: string }>;
  initialInvites: WorkspaceInvite[];
  actorPosition: Position;
}) {
  const router = useRouter();
  const [rawCsv, setRawCsv] = useState("");
  const [invites, setInvites] = useState<WorkspaceInvite[]>(initialInvites);
  const [submitting, setSubmitting] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const parsed = useMemo(() => parseRosterCsv(rawCsv, events), [rawCsv, events]);

  function handleDownloadTemplate() {
    const csv = buildRosterCsvTemplate(events[0]?.name);
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "template-roster-ilits-2028.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setRawCsv(text);
      setNotice(null);
    } catch {
      setNotice({ kind: "error", text: "Berkas CSV gagal dibaca. Coba pilih ulang atau tempel isi langsung." });
    } finally {
      input.value = "";
    }
  }

  async function refreshInvites() {
    const res = await fetch(`/api/workspaces/${workspaceId}/invites`, { cache: "no-store" });
    if (res.ok) {
      const payload = (await res.json().catch(() => ({}))) as { invites?: WorkspaceInvite[] };
      if (payload.invites) setInvites(payload.invites);
    }
    startTransition(() => router.refresh());
  }

  async function handleSubmit() {
    if (parsed.valid.length === 0) {
      setNotice({ kind: "error", text: "Belum ada baris valid untuk diimpor." });
      return;
    }
    setNotice(null);
    setSubmitting(true);
    try {
      let res: Response;
      let payload: {
        error?: string;
        summary?: { activated: number; queued: number; skipped: number; rejected: Array<{ row: number; reason: string }> };
      };
      try {
        res = await fetch(`/api/workspaces/${workspaceId}/invites`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rows: parsed.valid.map((item) => ({
              email: item.email,
              full_name: item.full_name ?? null,
              position: item.position,
              sub_event_id: item.sub_event_id,
            })),
          }),
        });
        payload = (await res.json().catch(() => ({}))) as typeof payload;
      } catch {
        setNotice({ kind: "error", text: "Koneksi gagal saat mengimpor roster." });
        return;
      }

      if (!res.ok || !payload.summary) {
        setNotice({ kind: "error", text: payload.error || "Gagal mengimpor roster." });
        return;
      }

      const s = payload.summary;
      setRawCsv("");
      const rejectedNote = s.rejected?.length ? `, ${s.rejected.length} ditolak` : "";
      const okMessage = `Impor selesai: ${s.activated} langsung aktif, ${s.queued} menunggu login OTP pertama, ${s.skipped} sudah terdaftar${rejectedNote}.`;
      try {
        await refreshInvites();
        setNotice({ kind: "success", text: okMessage });
      } catch {
        setNotice({ kind: "success", text: `${okMessage} Muat ulang halaman bila daftar belum terbaru.` });
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevoke(inviteId: string) {
    setNotice(null);
    setRevokingId(inviteId);
    try {
      let res: Response;
      try {
        res = await fetch(`/api/workspaces/${workspaceId}/invites?id=${encodeURIComponent(inviteId)}`, {
          method: "DELETE",
        });
      } catch {
        setNotice({ kind: "error", text: "Koneksi gagal saat mencabut undangan." });
        return;
      }

      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { error?: string };
        setNotice({ kind: "error", text: payload.error || "Gagal mencabut undangan." });
        return;
      }

      try {
        await refreshInvites();
        setNotice({ kind: "success", text: "Undangan pra-persetujuan dicabut." });
      } catch {
        setNotice({ kind: "success", text: "Undangan pra-persetujuan dicabut. Muat ulang halaman bila daftar belum terbaru." });
      }
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <details className="team-panel">
      <summary>
        Import CSV / Pre-Approved Roster {invites.length > 0 ? `(${invites.length} menunggu OTP)` : ""}
      </summary>
      <div className="roster-import-wrap">
        <p className="team-muted">
          Unggah CSV atau tempel langsung dari Google Sheets (<code>email,jabatan,sub_event,nama</code> — kolom <code>nama</code> opsional, kolom pertama menerima email ITS atau NRP saja). Jabatan yang dikenali: <code>PO, BPH, KADIV, WAKADIV, KASUBDIV, WAKASUBDIV, STAFF_AHLI, STAFF</code> — hanya jabatan sesuai atau di bawah hierarki admin yang dapat diimpor. Panitia yang sudah pernah login langsung aktif; yang belum login otomatis masuk saat verifikasi OTP pertama.
        </p>

        <div className="roster-import-actions">
          <button type="button" className="secondary" onClick={handleDownloadTemplate}>
            Unduh template CSV
          </button>
          <label className="secondary roster-file-btn">
            Pilih berkas .csv
            <input type="file" accept=".csv,.tsv,.txt,text/csv" onChange={handleFileChange} hidden />
          </label>
        </div>

        <div className="field">
          <label htmlFor={`roster-csv-${workspaceId}`}>Daftar email/NRP, jabatan, sub-event, dan nama (opsional)</label>
          <textarea
            id={`roster-csv-${workspaceId}`}
            rows={4}
            value={rawCsv}
            onChange={(e) => setRawCsv(e.target.value)}
            placeholder={`email,jabatan,sub_event,nama\n5025261204,STAFF,${events[0]?.name ?? "Safari Faculty"},Budi Santoso`}
          />
        </div>

        {(parsed.valid.length > 0 || parsed.errors.length > 0) && (
          <div className="roster-preview">
            <p className="field-hint">
              Pratinjau: <strong>{parsed.valid.length} valid</strong>
              {parsed.errors.length > 0 ? ` · ${parsed.errors.length} perlu diperbaiki` : ""}
            </p>
            {parsed.errors.length > 0 && (
              <ul className="roster-error-list">
                {parsed.errors.slice(0, 5).map((err) => (
                  <li key={`${err.row}-${err.reason}`} className="error">
                    Baris {err.row}: {err.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {notice && (
          <p className={`notice ${notice.kind === "error" ? "notice-error" : "notice-success"}`} role={notice.kind === "error" ? "alert" : "status"}>
            {notice.text}
          </p>
        )}

        <div>
          <button
            type="button"
            className="primary"
            disabled={submitting || parsed.valid.length === 0}
            onClick={handleSubmit}
          >
            {submitting ? "Mengimpor…" : `Impor ${parsed.valid.length} panitia`}
          </button>
        </div>

        {invites.length > 0 && (
          <div className="roster-pending">
            <h3>Menunggu login OTP pertama ({invites.length})</h3>
            <ul className="team-list">
              {invites.map((inv) => (
                <li key={inv.id} className="team-row">
                  <div>
                    <strong>{inv.full_name || inv.email}</strong>
                    {inv.full_name && <p className="member-email-sub">{inv.email}</p>}
                    <p className="team-muted">
                      {positionLabels[inv.position]}{inv.sub_event ? ` · ${inv.sub_event}` : ""}
                    </p>
                  </div>
                  {canManagePosition(actorPosition, inv.position) && (
                    <button
                      type="button"
                      className="plain-button team-danger"
                      disabled={revokingId !== null}
                      onClick={() => handleRevoke(inv.id)}
                    >
                      {revokingId === inv.id ? "Mencabut…" : "Cabut"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </details>
  );
}
