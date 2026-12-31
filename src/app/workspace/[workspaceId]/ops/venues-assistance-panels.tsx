"use client";

import { useMemo, useState } from "react";
import {
  assistanceStatusLabels,
  assistanceStatusOrder,
  computeAssistanceQuorum,
  isValidProofUrl,
  itsFacultyCodes,
  stakeholderConfirmationLabels,
  stakeholderConfirmationOrder,
  stakeholderRoleLabels,
  stakeholderRoleTypes,
  stakeholderSubEventLabels,
  stakeholderSubEventTypes,
  venueSubEventLabels,
  venueSubEventTypes,
  venueSurveyLabels,
  venueSurveyOrder,
  type AssistanceMode,
  type AssistanceSession,
  type AssistanceStatus,
  type OpsEntity,
  type StakeholderConfirmationStatus,
  type StakeholderEntry,
  type StakeholderRoleType,
  type StakeholderSubEventType,
  type VenueAllocation,
  type VenueSubEventType,
  type VenueSurveyStatus,
} from "@/modules/ops/types";

type SaveEntityFn = (
  entity: OpsEntity,
  input: Record<string, string | number | boolean | null>,
  key: string,
  okText: string,
) => Promise<boolean>;

function formatWibSchedule(iso: string | null): string {
  if (!iso) return "Jadwal belum ditentukan";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  try {
    return `${new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }).format(parsed)} WIB`;
  } catch {
    return iso;
  }
}

function isoToDatetimeLocal(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(d);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
    const hh = get("hour") === "24" ? "00" : get("hour");
    return `${get("year")}-${get("month")}-${get("day")}T${hh}:${get("minute")}`;
  } catch {
    return "";
  }
}

export function VenueAllocationsPanel({
  venues,
  canWrite,
  canDelete,
  busyKey,
  saveEntity,
  onError,
}: {
  venues: VenueAllocation[];
  canWrite: boolean;
  canDelete: boolean;
  busyKey: string | null;
  saveEntity: SaveEntityFn;
  onError: (msg: string) => void;
}) {
  const [facultyFilter, setFacultyFilter] = useState<string>("ALL");
  const [surveyFilter, setSurveyFilter] = useState<VenueSurveyStatus | "ALL">("ALL");
  const [formOpen, setFormOpen] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [facultyCode, setFacultyCode] = useState("FTEIC");
  const [departmentName, setDepartmentName] = useState("");
  const [subEventType, setSubEventType] = useState<VenueSubEventType>("SAFARI_FACULTY");
  const [primaryRoom, setPrimaryRoom] = useState("");
  const [backupRoom, setBackupRoom] = useState("");
  const [capacity, setCapacity] = useState("60");
  const [canEnterLab, setCanEnterLab] = useState(false);
  const [requiresPpe, setRequiresPpe] = useState(false);
  const [labSopNotes, setLabSopNotes] = useState("");
  const [surveyStatus, setSurveyStatus] = useState<VenueSurveyStatus>("BELUM_SURVEY");

  const filtered = useMemo(() => {
    return venues.filter((item) => {
      if (facultyFilter !== "ALL" && item.faculty_code !== facultyFilter) return false;
      if (surveyFilter !== "ALL" && item.survey_status !== surveyFilter) return false;
      return true;
    });
  }, [venues, facultyFilter, surveyFilter]);

  function resetForm() {
    setEditingId(null);
    setFacultyCode("FTEIC");
    setDepartmentName("");
    setSubEventType("SAFARI_FACULTY");
    setPrimaryRoom("");
    setBackupRoom("");
    setCapacity("60");
    setCanEnterLab(false);
    setRequiresPpe(false);
    setLabSopNotes("");
    setSurveyStatus("BELUM_SURVEY");
  }

  function startEdit(item: VenueAllocation) {
    setEditingId(item.id);
    setFacultyCode(item.faculty_code);
    setDepartmentName(item.department_name);
    setSubEventType(item.sub_event_type);
    setPrimaryRoom(item.primary_room);
    setBackupRoom(item.backup_room ?? "");
    setCapacity(String(item.capacity));
    setCanEnterLab(item.can_enter_lab);
    setRequiresPpe(item.requires_ppe);
    setLabSopNotes(item.lab_sop_notes ?? "");
    setSurveyStatus(item.survey_status);
    setFormOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (departmentName.trim().length < 2 || primaryRoom.trim().length < 1) {
      onError("Nama departemen dan ruangan utama wajib diisi.");
      return;
    }
    const ok = await saveEntity(
      "VENUE",
      {
        action: "SAVE",
        id: editingId,
        faculty_code: facultyCode,
        department_name: departmentName.trim(),
        sub_event_type: subEventType,
        primary_room: primaryRoom.trim(),
        backup_room: backupRoom.trim() || null,
        capacity: Number(capacity) || 0,
        can_enter_lab: canEnterLab,
        requires_ppe: requiresPpe,
        lab_sop_notes: labSopNotes.trim() || null,
        survey_status: surveyStatus,
      },
      "venue-submit",
      editingId ? "Alokasi ruangan diperbarui." : "Alokasi ruangan ditambahkan.",
    );
    if (ok) {
      resetForm();
      setFormOpen(false);
    }
  }

  return (
    <section id="ops-panel-ruangan" role="tabpanel" aria-labelledby="ops-tab-ruangan" className="ops-panel">
      <div className="ops-panel-head">
        <div>
          <h2>Matriks Alokasi Ruangan &amp; Lab (39 Departemen)</h2>
          <p className="field-hint">
            Petakan ruangan utama/cadangan, kapasitas, izin masuk laboratorium, kewajiban APD/PPE, dan status survei per departemen ITS.
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            className="primary"
            onClick={() => {
              if (formOpen && editingId) resetForm();
              setFormOpen((open) => !open);
            }}
          >
            {formOpen ? "Tutup formulir" : "+ Tambah Ruangan/Lab"}
          </button>
        )}
      </div>

      <div className="ops-filters" role="group" aria-label="Filter status survei ruangan">
        <button
          type="button"
          className={surveyFilter === "ALL" ? "ops-filter ops-filter-active" : "ops-filter"}
          onClick={() => setSurveyFilter("ALL")}
        >
          Semua ({venues.length})
        </button>
        {venueSurveyOrder.map((st) => (
          <button
            key={st}
            type="button"
            className={surveyFilter === st ? "ops-filter ops-filter-active" : "ops-filter"}
            onClick={() => setSurveyFilter(st)}
          >
            {venueSurveyLabels[st]} ({venues.filter((v) => v.survey_status === st).length})
          </button>
        ))}
        <select
          aria-label="Filter fakultas"
          className="ops-inline-select"
          value={facultyFilter}
          onChange={(e) => setFacultyFilter(e.target.value)}
        >
          <option value="ALL">Semua Fakultas</option>
          {itsFacultyCodes.map((code) => (
            <option key={code} value={code}>{code}</option>
          ))}
        </select>
      </div>

      {canWrite && formOpen && (
        <form className="ops-form" onSubmit={handleSubmit}>
          <h3>{editingId ? "Perbarui alokasi ruangan/lab" : "Tambah alokasi ruangan/lab departemen"}</h3>
          <div className="ops-form-grid">
            <div className="field">
              <label htmlFor="venue-faculty">Fakultas</label>
              <select id="venue-faculty" value={facultyCode} onChange={(e) => setFacultyCode(e.target.value)}>
                {itsFacultyCodes.map((code) => (
                  <option key={code} value={code}>{code}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="venue-dept">Departemen / Unit</label>
              <input
                id="venue-dept"
                required
                maxLength={140}
                value={departmentName}
                onChange={(e) => setDepartmentName(e.target.value)}
                placeholder="Mis. Teknik Informatika / Teknik Mesin"
              />
            </div>
            <div className="field">
              <label htmlFor="venue-sub">Jenis Sub-Event</label>
              <select
                id="venue-sub"
                value={subEventType}
                onChange={(e) => setSubEventType(e.target.value as VenueSubEventType)}
              >
                {venueSubEventTypes.map((t) => (
                  <option key={t} value={t}>{venueSubEventLabels[t]}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="venue-primary">Ruangan Utama</label>
              <input
                id="venue-primary"
                required
                maxLength={160}
                value={primaryRoom}
                onChange={(e) => setPrimaryRoom(e.target.value)}
                placeholder="Mis. Auditorium Tower 2 Lt. 10 / Lab Robotika"
              />
            </div>
            <div className="field">
              <label htmlFor="venue-backup">Ruangan Cadangan (opsional)</label>
              <input
                id="venue-backup"
                maxLength={160}
                value={backupRoom}
                onChange={(e) => setBackupRoom(e.target.value)}
                placeholder="Mis. Ruang Kelas IF-103"
              />
            </div>
            <div className="field">
              <label htmlFor="venue-cap">Kapasitas Peserta</label>
              <input
                id="venue-cap"
                type="number"
                min={0}
                max={20000}
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="venue-survey">Status Survei</label>
              <select
                id="venue-survey"
                value={surveyStatus}
                onChange={(e) => setSurveyStatus(e.target.value as VenueSurveyStatus)}
              >
                {venueSurveyOrder.map((st) => (
                  <option key={st} value={st}>{venueSurveyLabels[st]}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="ops-check-row">
            <label className="ops-check-pill">
              <input
                type="checkbox"
                checked={canEnterLab}
                onChange={(e) => setCanEnterLab(e.target.checked)}
              />
              <span>Peserta boleh masuk area laboratorium</span>
            </label>
            <label className="ops-check-pill">
              <input
                type="checkbox"
                checked={requiresPpe}
                onChange={(e) => setRequiresPpe(e.target.checked)}
              />
              <span>Wajib APD / PPE (sepatu tertutup, jas lab, kacamata)</span>
            </label>
          </div>

          <div className="field">
            <label htmlFor="venue-sop">Catatan SOP Lab / Aturan Ruangan (opsional)</label>
            <input
              id="venue-sop"
              maxLength={1000}
              value={labSopNotes}
              onChange={(e) => setLabSopNotes(e.target.value)}
              placeholder="Mis. Maksimal 15 peserta per kloter masuk lab, dilarang membawa tas/makanan."
            />
          </div>

          <div className="ops-form-actions">
            <button type="submit" className="primary" disabled={busyKey !== null}>
              {busyKey === "venue-submit" ? "Menyimpan..." : editingId ? "Simpan perubahan" : "Simpan ruangan"}
            </button>
            <button type="button" className="secondary" disabled={busyKey !== null} onClick={() => { resetForm(); setFormOpen(false); }}>
              Batal
            </button>
          </div>
        </form>
      )}

      {filtered.length === 0 ? (
        <div className="ops-empty">
          <strong>{venues.length === 0 ? "Belum ada data alokasi ruangan/lab" : "Tidak ada ruangan yang cocok dengan filter"}</strong>
          <p className="field-hint">
            Catat ruang utama, cadangan, kapasitas, dan SOP laboratorium 39 departemen untuk Safari Faculty, ODL, TCP, hingga Start/End Point.
          </p>
          {canWrite && !formOpen && (
            <button type="button" className="secondary" onClick={() => setFormOpen(true)}>
              Tambah ruangan pertama
            </button>
          )}
        </div>
      ) : (
        <ul className="ops-list">
          {filtered.map((item) => (
            <li key={item.id} className="ops-card">
              <div className="ops-card-head">
                <div>
                  <div className="ops-title-row">
                    <span className="ops-pill ops-pill-zone">{item.faculty_code}</span>
                    <h3>{item.department_name}</h3>
                    <span className="ops-pill ops-pill-neutral">{venueSubEventLabels[item.sub_event_type]}</span>
                  </div>
                  <p className="ops-subtitle">
                    Utama: <strong>{item.primary_room}</strong>
                    {item.backup_room ? ` · Cadangan: ${item.backup_room}` : ""}
                    {item.capacity > 0 ? ` · Kapasitas ${item.capacity.toLocaleString("id-ID")} orang` : ""}
                  </p>
                </div>
                <div className="ops-badges">
                  <span
                    className={`ops-pill ${
                      item.survey_status === "FIKSASI"
                        ? "ops-pill-approved"
                        : item.survey_status === "TERSURVEY"
                          ? "ops-pill-in_progress"
                          : "ops-pill-not_started"
                    }`}
                  >
                    {venueSurveyLabels[item.survey_status]}
                  </span>
                  {item.can_enter_lab && <span className="ops-pill ops-pill-zone">Boleh Masuk Lab</span>}
                  {item.requires_ppe && <span className="ops-pill ops-pill-ppe">Wajib APD/PPE</span>}
                </div>
              </div>

              {item.lab_sop_notes && <p className="ops-note">SOP Lab: {item.lab_sop_notes}</p>}

              <div className="ops-card-foot">
                <span className="field-hint">
                  {item.surveyed_at ? `Disurvei: ${formatWibSchedule(item.surveyed_at)}` : "Belum disurvei"}
                </span>
                <div className="ops-actions">
                  {canWrite && item.survey_status !== "FIKSASI" && (
                    <button
                      type="button"
                      className="secondary ops-btn-sm"
                      disabled={busyKey !== null}
                      onClick={() =>
                        void saveEntity(
                          "VENUE",
                          {
                            action: "SAVE",
                            id: item.id,
                            faculty_code: item.faculty_code,
                            department_name: item.department_name,
                            sub_event_type: item.sub_event_type,
                            primary_room: item.primary_room,
                            backup_room: item.backup_room,
                            capacity: item.capacity,
                            can_enter_lab: item.can_enter_lab,
                            requires_ppe: item.requires_ppe,
                            lab_sop_notes: item.lab_sop_notes,
                            survey_status: "FIKSASI",
                          },
                          `venue-fix-${item.id}`,
                          `${item.department_name} ditandai Fiksasi Ruangan.`,
                        )
                      }
                    >
                      ✓ Tandai Fiksasi
                    </button>
                  )}
                  {canWrite && (
                    <button type="button" className="secondary ops-btn-sm" disabled={busyKey !== null} onClick={() => startEdit(item)}>
                      Ubah
                    </button>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      className="plain-button team-danger ops-btn-sm"
                      disabled={busyKey !== null}
                      onClick={() =>
                        void saveEntity("VENUE", { action: "DELETE", id: item.id }, `venue-del-${item.id}`, `Alokasi ${item.department_name} dihapus.`)
                      }
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function AssistanceStakeholdersPanel({
  stakeholders,
  sessions,
  canWrite,
  canDelete,
  busyKey,
  saveEntity,
  onError,
}: {
  stakeholders: StakeholderEntry[];
  sessions: AssistanceSession[];
  canWrite: boolean;
  canDelete: boolean;
  busyKey: string | null;
  saveEntity: SaveEntityFn;
  onError: (msg: string) => void;
}) {
  // Assistance session form
  const [assistFormOpen, setAssistFormOpen] = useState(false);
  const [assistId, setAssistId] = useState<string | null>(null);
  const [assistStakeholderId, setAssistStakeholderId] = useState("");
  const [orgName, setOrgName] = useState("");
  const [assistFaculty, setAssistFaculty] = useState("FTEIC");
  const [scheduledAt, setScheduledAt] = useState("");
  const [mode, setMode] = useState<AssistanceMode>("OFFLINE");
  const [locationOrLink, setLocationOrLink] = useState("");
  const [staffliJoined, setStaffliJoined] = useState(false);
  const [picPrJoined, setPicPrJoined] = useState(false);
  const [picOdlJoined, setPicOdlJoined] = useState(false);
  const [picTcpJoined, setPicTcpJoined] = useState(false);
  const [picSpepJoined, setPicSpepJoined] = useState(false);
  const [picSfJoined, setPicSfJoined] = useState(false);
  const [pptCanvaUrl, setPptCanvaUrl] = useState("");
  const [minutesDocUrl, setMinutesDocUrl] = useState("");
  const [assistStatus, setAssistStatus] = useState<AssistanceStatus>("TERJADWAL");
  const [assistNotes, setAssistNotes] = useState("");

  // Stakeholder directory form
  const [stFormOpen, setStFormOpen] = useState(false);
  const [stId, setStId] = useState<string | null>(null);
  const [stRole, setStRole] = useState<StakeholderRoleType>("DEKAN");
  const [stFullName, setStFullName] = useState("");
  const [stFaculty, setStFaculty] = useState("FTEIC");
  const [stDeptOrg, setStDeptOrg] = useState("");
  const [stSubEvent, setStSubEvent] = useState<StakeholderSubEventType>("SAFARI_FACULTY");
  const [stStatus, setStStatus] = useState<StakeholderConfirmationStatus>("BELUM_DIHUBUNGI");
  const [stNotes, setStNotes] = useState("");

  function resetAssistForm() {
    setAssistId(null);
    setAssistStakeholderId("");
    setOrgName("");
    setAssistFaculty("FTEIC");
    setScheduledAt("");
    setMode("OFFLINE");
    setLocationOrLink("");
    setStaffliJoined(false);
    setPicPrJoined(false);
    setPicOdlJoined(false);
    setPicTcpJoined(false);
    setPicSpepJoined(false);
    setPicSfJoined(false);
    setPptCanvaUrl("");
    setMinutesDocUrl("");
    setAssistStatus("TERJADWAL");
    setAssistNotes("");
  }

  function startEditAssist(item: AssistanceSession) {
    setAssistId(item.id);
    setAssistStakeholderId(item.stakeholder_id ?? "");
    setOrgName(item.organization_name);
    setAssistFaculty(item.faculty_code);
    setScheduledAt(isoToDatetimeLocal(item.scheduled_at));
    setMode(item.mode);
    setLocationOrLink(item.location_or_link ?? "");
    setStaffliJoined(item.staffli_joined);
    setPicPrJoined(item.pic_pr_joined);
    setPicOdlJoined(item.pic_odl_joined);
    setPicTcpJoined(item.pic_tcp_joined);
    setPicSpepJoined(item.pic_spep_joined);
    setPicSfJoined(item.pic_sf_joined);
    setPptCanvaUrl(item.ppt_canva_url ?? "");
    setMinutesDocUrl(item.minutes_doc_url ?? "");
    setAssistStatus(item.status);
    setAssistNotes(item.notes ?? "");
    setAssistFormOpen(true);
  }

  async function handleAssistSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isValidProofUrl(pptCanvaUrl)) {
      onError("Tautan PPT Asistensi harus menggunakan HTTPS Google Drive, Docs, atau Canva.");
      return;
    }
    if (!isValidProofUrl(minutesDocUrl)) {
      onError("Tautan notulensi harus menggunakan HTTPS Google Drive, Docs, atau Canva.");
      return;
    }
    const ok = await saveEntity(
      "ASSISTANCE",
      {
        action: "SAVE",
        id: assistId,
        stakeholder_id: assistStakeholderId || null,
        organization_name: orgName.trim(),
        faculty_code: assistFaculty,
        scheduled_at: scheduledAt || null,
        mode,
        location_or_link: locationOrLink.trim() || null,
        staffli_joined: staffliJoined,
        pic_pr_joined: picPrJoined,
        pic_odl_joined: picOdlJoined,
        pic_tcp_joined: picTcpJoined,
        pic_spep_joined: picSpepJoined,
        pic_sf_joined: picSfJoined,
        ppt_canva_url: pptCanvaUrl.trim() || null,
        minutes_doc_url: minutesDocUrl.trim() || null,
        status: assistStatus,
        notes: assistNotes.trim() || null,
      },
      "assist-submit",
      assistId ? "Sesi asistensi diperbarui." : "Sesi asistensi HMD/BEM-F ditambahkan.",
    );
    if (ok) {
      resetAssistForm();
      setAssistFormOpen(false);
    }
  }

  function resetStForm() {
    setStId(null);
    setStRole("DEKAN");
    setStFullName("");
    setStFaculty("FTEIC");
    setStDeptOrg("");
    setStSubEvent("SAFARI_FACULTY");
    setStStatus("BELUM_DIHUBUNGI");
    setStNotes("");
  }

  function startEditStakeholder(item: StakeholderEntry) {
    setStId(item.id);
    setStRole(item.role_type);
    setStFullName(item.full_name_with_title);
    setStFaculty(item.faculty_code);
    setStDeptOrg(item.department_or_org);
    setStSubEvent(item.sub_event_type);
    setStStatus(item.confirmation_status);
    setStNotes(item.notes ?? "");
    setStFormOpen(true);
  }

  async function handleStSubmit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await saveEntity(
      "STAKEHOLDER",
      {
        action: "SAVE",
        id: stId,
        role_type: stRole,
        full_name_with_title: stFullName.trim(),
        faculty_code: stFaculty,
        department_or_org: stDeptOrg.trim(),
        sub_event_type: stSubEvent,
        confirmation_status: stStatus,
        notes: stNotes.trim() || null,
      },
      "st-submit",
      stId ? "Data stakeholder diperbarui." : "Stakeholder ditambahkan ke direktori.",
    );
    if (ok) {
      resetStForm();
      setStFormOpen(false);
    }
  }

  return (
    <section id="ops-panel-asistensi" role="tabpanel" aria-labelledby="ops-tab-asistensi" className="ops-panel">
      {/* Bagian 1: Readiness Asistensi HMD / BEM-F */}
      <div className="ops-panel-head">
        <div>
          <h2>Readiness Asistensi HMD &amp; BEM-F</h2>
          <p className="field-hint">
            Pantau jadwal asistensi, kuorum wajib minimal 1 Staffli + 5 PIC lintas sub-event (PR, ODL, TCP, Start/End Point, Safari Faculty), tautan PPT Canva, dan notulensi.
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            className="primary"
            onClick={() => {
              if (assistFormOpen && assistId) resetAssistForm();
              setAssistFormOpen((open) => !open);
            }}
          >
            {assistFormOpen ? "Tutup form asistensi" : "+ Jadwalkan Asistensi"}
          </button>
        )}
      </div>

      {canWrite && assistFormOpen && (
        <form className="ops-form" onSubmit={handleAssistSubmit}>
          <h3>{assistId ? "Perbarui sesi asistensi" : "Tambah sesi asistensi HMD / BEM-F"}</h3>
          <div className="ops-form-grid">
            <div className="field">
              <label htmlFor="as-org">Nama HMD / BEM-F</label>
              <input
                id="as-org"
                required
                maxLength={140}
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="Mis. HMTC (Teknik Informatika) / BEM FTEIC"
              />
            </div>
            <div className="field">
              <label htmlFor="as-fac">Fakultas</label>
              <select id="as-fac" value={assistFaculty} onChange={(e) => setAssistFaculty(e.target.value)}>
                {itsFacultyCodes.map((code) => (
                  <option key={code} value={code}>{code}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="as-st">Tautkan Perwakilan Stakeholder (opsional)</label>
              <select id="as-st" value={assistStakeholderId} onChange={(e) => setAssistStakeholderId(e.target.value)}>
                <option value="">Tidak ditautkan</option>
                {stakeholders.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.full_name_with_title} ({st.department_or_org})
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="as-sched">Jadwal Asistensi (WIB)</label>
              <input id="as-sched" type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="as-mode">Mode</label>
              <select id="as-mode" value={mode} onChange={(e) => setMode(e.target.value as AssistanceMode)}>
                <option value="OFFLINE">Offline (Tatap Muka)</option>
                <option value="ONLINE">Online (Zoom / Meet)</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="as-status">Status Asistensi</label>
              <select id="as-status" value={assistStatus} onChange={(e) => setAssistStatus(e.target.value as AssistanceStatus)}>
                {assistanceStatusOrder.map((st) => (
                  <option key={st} value={st}>{assistanceStatusLabels[st]}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor="as-loc">Lokasi Ruangan atau Tautan Rapat</label>
            <input id="as-loc" maxLength={500} value={locationOrLink} onChange={(e) => setLocationOrLink(e.target.value)} placeholder="Mis. Sekre HMTC Tower 2 / Link Zoom" />
          </div>

          <fieldset className="ops-quorum-box">
            <legend>Checklist Kuorum Wajib (Min. 1 Staffli + 5 PIC Lintas Sub-Event)</legend>
            <div className="ops-check-row">
              <label className="ops-check-pill">
                <input type="checkbox" checked={staffliJoined} onChange={(e) => setStaffliJoined(e.target.checked)} />
                <span>Staff Ahli (1+)</span>
              </label>
              <label className="ops-check-pill">
                <input type="checkbox" checked={picPrJoined} onChange={(e) => setPicPrJoined(e.target.checked)} />
                <span>PIC PR</span>
              </label>
              <label className="ops-check-pill">
                <input type="checkbox" checked={picOdlJoined} onChange={(e) => setPicOdlJoined(e.target.checked)} />
                <span>PIC ODL</span>
              </label>
              <label className="ops-check-pill">
                <input type="checkbox" checked={picTcpJoined} onChange={(e) => setPicTcpJoined(e.target.checked)} />
                <span>PIC TCP</span>
              </label>
              <label className="ops-check-pill">
                <input type="checkbox" checked={picSpepJoined} onChange={(e) => setPicSpepJoined(e.target.checked)} />
                <span>PIC Start/End Point</span>
              </label>
              <label className="ops-check-pill">
                <input type="checkbox" checked={picSfJoined} onChange={(e) => setPicSfJoined(e.target.checked)} />
                <span>PIC Safari Faculty</span>
              </label>
            </div>
          </fieldset>

          <div className="ops-form-grid">
            <div className="field">
              <label htmlFor="as-ppt">Tautan PPT Asistensi (Canva / Drive)</label>
              <input id="as-ppt" type="url" maxLength={500} value={pptCanvaUrl} onChange={(e) => setPptCanvaUrl(e.target.value)} placeholder="https://www.canva.com/design/..." />
            </div>
            <div className="field">
              <label htmlFor="as-min">Tautan Notulensi Asistensi (Docs / Drive)</label>
              <input id="as-min" type="url" maxLength={500} value={minutesDocUrl} onChange={(e) => setMinutesDocUrl(e.target.value)} placeholder="https://docs.google.com/document/d/..." />
            </div>
          </div>

          <div className="field">
            <label htmlFor="as-notes">Catatan Hasil Asistensi (opsional)</label>
            <input id="as-notes" maxLength={1000} value={assistNotes} onChange={(e) => setAssistNotes(e.target.value)} placeholder="Mis. HMD menyetujui rute lab & mengirimkan daftar pemateri ODL." />
          </div>

          <div className="ops-form-actions">
            <button type="submit" className="primary" disabled={busyKey !== null}>
              {busyKey === "assist-submit" ? "Menyimpan..." : assistId ? "Simpan perubahan" : "Simpan asistensi"}
            </button>
            <button type="button" className="secondary" disabled={busyKey !== null} onClick={() => { resetAssistForm(); setAssistFormOpen(false); }}>
              Batal
            </button>
          </div>
        </form>
      )}

      {sessions.length === 0 ? (
        <div className="ops-empty">
          <strong>Belum ada sesi asistensi HMD/BEM-F tercatat</strong>
          <p className="field-hint">Jadwalkan asistensi seluruh HMD &amp; BEM-F untuk memastikan keselarasan teknis 4 sub-event Central Event.</p>
        </div>
      ) : (
        <ul className="ops-list">
          {sessions.map((item) => {
            const quorum = computeAssistanceQuorum(item);
            return (
              <li key={item.id} className="ops-card">
                <div className="ops-card-head">
                  <div>
                    <div className="ops-title-row">
                      <span className="ops-pill ops-pill-zone">{item.faculty_code}</span>
                      <h3>{item.organization_name}</h3>
                      <span className="ops-pill ops-pill-neutral">{item.mode}</span>
                    </div>
                    <p className="field-hint">
                      {formatWibSchedule(item.scheduled_at)}
                      {item.location_or_link ? ` · ${item.location_or_link}` : ""}
                      {item.stakeholder_name ? ` · Kontak: ${item.stakeholder_name}` : ""}
                    </p>
                  </div>
                  <div className="ops-badges">
                    <span className={`ops-pill ${item.status === "SELESAI" ? "ops-pill-approved" : item.status === "TERJADWAL" ? "ops-pill-in_progress" : "ops-pill-not_started"}`}>
                      {assistanceStatusLabels[item.status]}
                    </span>
                    <span className={`ops-pill ${quorum.quorumMet ? "ops-pill-approved" : "ops-pill-ppe"}`}>
                      {quorum.quorumMet
                        ? "Kuorum 1+5 Terpenuhi ✓"
                        : `Kuorum: ${item.staffli_joined ? "1" : "0"} Staffli + ${quorum.joinedPicCount}/5 PIC`}
                    </span>
                  </div>
                </div>

                <div className="ops-quorum-chips" aria-label="Status kehadiran tim asistensi">
                  <span className="ops-q-chip" data-ok={item.staffli_joined ? "true" : "false"}>Staffli</span>
                  <span className="ops-q-chip" data-ok={item.pic_pr_joined ? "true" : "false"}>PR</span>
                  <span className="ops-q-chip" data-ok={item.pic_odl_joined ? "true" : "false"}>ODL</span>
                  <span className="ops-q-chip" data-ok={item.pic_tcp_joined ? "true" : "false"}>TCP</span>
                  <span className="ops-q-chip" data-ok={item.pic_spep_joined ? "true" : "false"}>SP/EP</span>
                  <span className="ops-q-chip" data-ok={item.pic_sf_joined ? "true" : "false"}>Safari</span>
                </div>

                {item.notes && <p className="ops-note">{item.notes}</p>}

                <div className="ops-card-foot">
                  <div className="ops-links">
                    {item.ppt_canva_url && isValidProofUrl(item.ppt_canva_url) && (
                      <a className="workspace-link" href={item.ppt_canva_url} target="_blank" rel="noreferrer">
                        PPT Asistensi ↗
                      </a>
                    )}
                    {item.minutes_doc_url && isValidProofUrl(item.minutes_doc_url) && (
                      <a className="workspace-link" href={item.minutes_doc_url} target="_blank" rel="noreferrer">
                        Notulensi ↗
                      </a>
                    )}
                  </div>
                  <div className="ops-actions">
                    {canWrite && (
                      <button type="button" className="secondary ops-btn-sm" disabled={busyKey !== null} onClick={() => startEditAssist(item)}>
                        Ubah / Cek Kuorum
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        className="plain-button team-danger ops-btn-sm"
                        disabled={busyKey !== null}
                        onClick={() =>
                          void saveEntity("ASSISTANCE", { action: "DELETE", id: item.id }, `as-del-${item.id}`, `Asistensi ${item.organization_name} dihapus.`)
                        }
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Bagian 2: Direktori Stakeholder Resmi */}
      <div className="ops-divider" />

      <div className="ops-panel-head">
        <div>
          <h3>Direktori Stakeholder Resmi (Nama &amp; Gelar Surat/Sertifikat)</h3>
          <p className="field-hint">
            Simpan nama lengkap + gelar akademik resmi Dekan, Dosen ODL, Perwakilan HMD &amp; BEM-F tanpa menyimpan data pribadi sensitif.
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (stFormOpen && stId) resetStForm();
              setStFormOpen((open) => !open);
            }}
          >
            {stFormOpen ? "Tutup form stakeholder" : "+ Tambah Stakeholder"}
          </button>
        )}
      </div>

      {canWrite && stFormOpen && (
        <form className="ops-form" onSubmit={handleStSubmit}>
          <h3>{stId ? "Perbarui data stakeholder" : "Tambah stakeholder resmi"}</h3>
          <div className="ops-form-grid">
            <div className="field">
              <label htmlFor="st-role">Peran</label>
              <select id="st-role" value={stRole} onChange={(e) => setStRole(e.target.value as StakeholderRoleType)}>
                {stakeholderRoleTypes.map((r) => (
                  <option key={r} value={r}>{stakeholderRoleLabels[r]}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="st-name">Nama Lengkap &amp; Gelar Resmi</label>
              <input
                id="st-name"
                required
                maxLength={180}
                value={stFullName}
                onChange={(e) => setStFullName(e.target.value)}
                placeholder="Mis. Prof. Dr. Ir. Contoh Nama, M.Sc."
              />
            </div>
            <div className="field">
              <label htmlFor="st-fac">Fakultas</label>
              <select id="st-fac" value={stFaculty} onChange={(e) => setStFaculty(e.target.value)}>
                {itsFacultyCodes.map((code) => (
                  <option key={code} value={code}>{code}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="st-dept">Departemen / Lembaga</label>
              <input
                id="st-dept"
                required
                maxLength={140}
                value={stDeptOrg}
                onChange={(e) => setStDeptOrg(e.target.value)}
                placeholder="Mis. Dekanat FTEIC / HMTC"
              />
            </div>
            <div className="field">
              <label htmlFor="st-sub">Sub-Event Terkait</label>
              <select id="st-sub" value={stSubEvent} onChange={(e) => setStSubEvent(e.target.value as StakeholderSubEventType)}>
                {stakeholderSubEventTypes.map((s) => (
                  <option key={s} value={s}>{stakeholderSubEventLabels[s]}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="st-status">Status Konfirmasi</label>
              <select id="st-status" value={stStatus} onChange={(e) => setStStatus(e.target.value as StakeholderConfirmationStatus)}>
                {stakeholderConfirmationOrder.map((c) => (
                  <option key={c} value={c}>{stakeholderConfirmationLabels[c]}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor="st-notes">Catatan Protokol / Sertifikat (opsional)</label>
            <input id="st-notes" maxLength={500} value={stNotes} onChange={(e) => setStNotes(e.target.value)} placeholder="Mis. Ejaan gelar sudah diverifikasi sekretariat departemen." />
          </div>
          <div className="ops-form-actions">
            <button type="submit" className="primary" disabled={busyKey !== null}>
              {busyKey === "st-submit" ? "Menyimpan..." : stId ? "Simpan perubahan" : "Simpan stakeholder"}
            </button>
            <button type="button" className="secondary" disabled={busyKey !== null} onClick={() => { resetStForm(); setStFormOpen(false); }}>
              Batal
            </button>
          </div>
        </form>
      )}

      {stakeholders.length === 0 ? (
        <div className="ops-empty">
          <strong>Belum ada stakeholder tercatat di direktori</strong>
          <p className="field-hint">Lengkapi daftar Dekan, Dosen ODL, dan perwakilan HMD/BEM-F sebagai acuan penulisan surat &amp; sertifikat.</p>
        </div>
      ) : (
        <ul className="ops-list">
          {stakeholders.map((item) => (
            <li key={item.id} className="ops-card">
              <div className="ops-card-head">
                <div>
                  <div className="ops-title-row">
                    <span className="ops-pill ops-pill-zone">{item.faculty_code}</span>
                    <h3>{item.full_name_with_title}</h3>
                  </div>
                  <p className="field-hint">
                    {stakeholderRoleLabels[item.role_type]} · {item.department_or_org} · {stakeholderSubEventLabels[item.sub_event_type]}
                  </p>
                </div>
                <span
                  className={`ops-pill ${
                    item.confirmation_status === "TERKONFIRMASI"
                      ? "ops-pill-approved"
                      : item.confirmation_status === "DIHUBUNGI"
                        ? "ops-pill-in_progress"
                        : "ops-pill-not_started"
                  }`}
                >
                  {stakeholderConfirmationLabels[item.confirmation_status]}
                </span>
              </div>
              {item.notes && <p className="ops-note">{item.notes}</p>}
              {(canWrite || canDelete) && (
                <div className="ops-card-foot">
                  <span className="field-hint">Diperbarui oleh {item.updated_by ?? "panitia"}</span>
                  <div className="ops-actions">
                    {canWrite && (
                      <button type="button" className="secondary ops-btn-sm" disabled={busyKey !== null} onClick={() => startEditStakeholder(item)}>
                        Ubah
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        className="plain-button team-danger ops-btn-sm"
                        disabled={busyKey !== null}
                        onClick={() =>
                          void saveEntity("STAKEHOLDER", { action: "DELETE", id: item.id }, `st-del-${item.id}`, `${item.full_name_with_title} dihapus.`)
                        }
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
