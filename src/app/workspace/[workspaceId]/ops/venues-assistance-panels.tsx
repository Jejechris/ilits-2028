"use client";

import { useEffect, useMemo, useState } from "react";
import { EmptyState } from "@/components/ui/empty-state";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import {
  assistanceStatusLabels,
  assistanceStatusOrder,
  computeAssistanceQuorum,
  computeDelegationOverQuota,
  isValidGoogleMapsUrl,
  isValidProofUrl,
  isValidQuizOrDocUrl,
  itsFacultyCodes,
  needsLteAvCheck,
  parseStudyProgramsInput,
  responsivenessStatusLabels,
  responsivenessStatusOrder,
  stakeholderConfirmationLabels,
  stakeholderContactLabels,
  stakeholderContactOrder,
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
  type ResponsivenessStatus,
  type StakeholderContactStatus,
  type StakeholderEntry,
  type StakeholderRoleType,
  type StakeholderSubEventType,
  type VenueAllocation,
  type VenueSubEventType,
  type VenueSurveyStatus,
} from "@/modules/ops/types";

type SaveEntityFn = (
  entity: OpsEntity,
  input: Record<string, string | number | boolean | string[] | null>,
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
  externalNeedsAvOnly = false,
  onClearExternalAnomaly,
}: {
  venues: VenueAllocation[];
  canWrite: boolean;
  canDelete: boolean;
  busyKey: string | null;
  saveEntity: SaveEntityFn;
  onError: (msg: string) => void;
  externalNeedsAvOnly?: boolean;
  onClearExternalAnomaly?: () => void;
}) {
  const [facultyFilter, setFacultyFilter] = useState<string>("ALL");
  const [surveyFilter, setSurveyFilter] = useState<VenueSurveyStatus | "ALL" | "NEEDS_AV">(
    externalNeedsAvOnly ? "NEEDS_AV" : "ALL",
  );
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [facultyCode, setFacultyCode] = useState("FTEIC");
  const [departmentName, setDepartmentName] = useState("");
  const [hmdName, setHmdName] = useState("");
  const [studyProgramsText, setStudyProgramsText] = useState("");
  const [subEventType, setSubEventType] = useState<VenueSubEventType>("SAFARI_FACULTY");
  const [primaryRoom, setPrimaryRoom] = useState("");
  const [backupRoom, setBackupRoom] = useState("");
  const [capacity, setCapacity] = useState("60");
  const [maxGroupCapacity, setMaxGroupCapacity] = useState("50");
  const [openingPriorityOrder, setOpeningPriorityOrder] = useState("");
  const [micCount, setMicCount] = useState("2");
  const [avCheckedByLte, setAvCheckedByLte] = useState(false);
  const [avCheckNotes, setAvCheckNotes] = useState("");
  const [canEnterLab, setCanEnterLab] = useState(false);
  const [requiresPpe, setRequiresPpe] = useState(false);
  const [toaAvailable, setToaAvailable] = useState(false);
  const [mapsUrl, setMapsUrl] = useState("");
  const [redZoneNotes, setRedZoneNotes] = useState("");
  const [labSopNotes, setLabSopNotes] = useState("");
  const [surveyStatus, setSurveyStatus] = useState<VenueSurveyStatus>("BELUM_SURVEY");

  useEffect(() => {
    if (externalNeedsAvOnly) {
      setSurveyFilter("NEEDS_AV");
    }
  }, [externalNeedsAvOnly]);

  const effectiveSurveyFilter = externalNeedsAvOnly ? "NEEDS_AV" : surveyFilter;

  const needsAvCount = useMemo(
    () => venues.filter((item) => needsLteAvCheck(item)).length,
    [venues],
  );

  const filtered = useMemo(() => {
    return venues.filter((item) => {
      if (facultyFilter !== "ALL" && item.faculty_code !== facultyFilter) return false;
      if (effectiveSurveyFilter === "NEEDS_AV") return needsLteAvCheck(item);
      if (effectiveSurveyFilter !== "ALL" && item.survey_status !== effectiveSurveyFilter) return false;
      return true;
    });
  }, [venues, facultyFilter, effectiveSurveyFilter]);

  function resetForm() {
    setEditingId(null);
    setFacultyCode("FTEIC");
    setDepartmentName("");
    setHmdName("");
    setStudyProgramsText("");
    setSubEventType("SAFARI_FACULTY");
    setPrimaryRoom("");
    setBackupRoom("");
    setCapacity("60");
    setMaxGroupCapacity("50");
    setOpeningPriorityOrder("");
    setMicCount("2");
    setAvCheckedByLte(false);
    setAvCheckNotes("");
    setCanEnterLab(false);
    setRequiresPpe(false);
    setToaAvailable(false);
    setMapsUrl("");
    setRedZoneNotes("");
    setLabSopNotes("");
    setSurveyStatus("BELUM_SURVEY");
  }

  function startCreate() {
    resetForm();
    setDrawerOpen(true);
  }

  function startEdit(item: VenueAllocation) {
    setEditingId(item.id);
    setFacultyCode(item.faculty_code);
    setDepartmentName(item.department_name);
    setHmdName(item.hmd_name ?? "");
    setStudyProgramsText((item.study_programs ?? []).join(", "));
    setSubEventType(item.sub_event_type);
    setPrimaryRoom(item.primary_room);
    setBackupRoom(item.backup_room ?? "");
    setCapacity(String(item.capacity));
    setMaxGroupCapacity(String(item.max_group_capacity ?? 50));
    setOpeningPriorityOrder(item.opening_priority_order != null ? String(item.opening_priority_order) : "");
    setMicCount(String(item.mic_count ?? 2));
    setAvCheckedByLte(item.av_checked_by_lte ?? false);
    setAvCheckNotes(item.av_check_notes ?? "");
    setCanEnterLab(item.can_enter_lab);
    setRequiresPpe(item.requires_ppe);
    setToaAvailable(item.toa_available ?? false);
    setMapsUrl(item.maps_url ?? "");
    setRedZoneNotes(item.red_zone_notes ?? "");
    setLabSopNotes(item.lab_sop_notes ?? "");
    setSurveyStatus(item.survey_status);
    setDrawerOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (departmentName.trim().length < 2 || primaryRoom.trim().length < 1) {
      onError("Nama departemen dan ruangan utama wajib diisi.");
      return;
    }
    if (mapsUrl.trim() && !isValidGoogleMapsUrl(mapsUrl)) {
      onError("Tautan peta titik kumpul harus menggunakan Google Maps HTTPS resmi (maps.app.goo.gl / google.com/maps).");
      return;
    }
    const ok = await saveEntity(
      "VENUE",
      {
        action: "SAVE",
        id: editingId,
        faculty_code: facultyCode,
        department_name: departmentName.trim(),
        hmd_name: hmdName.trim() || null,
        study_programs: parseStudyProgramsInput(studyProgramsText),
        sub_event_type: subEventType,
        primary_room: primaryRoom.trim(),
        backup_room: backupRoom.trim() || null,
        capacity: Number(capacity) || 0,
        max_group_capacity: Math.max(1, Number(maxGroupCapacity) || 50),
        can_enter_lab: canEnterLab,
        requires_ppe: requiresPpe,
        toa_available: toaAvailable,
        maps_url: mapsUrl.trim() || null,
        red_zone_notes: redZoneNotes.trim() || null,
        lab_sop_notes: labSopNotes.trim() || null,
        opening_priority_order: openingPriorityOrder.trim() ? Number(openingPriorityOrder) : null,
        av_checked_by_lte: avCheckedByLte,
        mic_count: Math.max(0, Number(micCount) || 0),
        av_check_notes: avCheckNotes.trim() || null,
        survey_status: surveyStatus,
      },
      "venue-submit",
      editingId ? "Alokasi ruangan diperbarui." : "Alokasi ruangan ditambahkan.",
    );
    if (ok) {
      resetForm();
      setDrawerOpen(false);
    }
  }

  function applyLocalSurveyFilter(next: VenueSurveyStatus | "ALL" | "NEEDS_AV") {
    if (externalNeedsAvOnly && next !== "NEEDS_AV") {
      onClearExternalAnomaly?.();
    }
    setSurveyFilter(next);
  }

  return (
    <section id="ops-panel-ruangan" role="tabpanel" aria-labelledby="ops-tab-ruangan" className="ops-panel">
      <div className="ops-panel-head">
        <div>
          <h2>Ruangan &amp; Cek AV (LTE × SFS)</h2>
          <p className="field-hint">
            Matriks ruang utama/cadangan 40 departemen, urutan buka 04.00 WIB, area Red Zone, ketersediaan TOA HMD, dan serah-terima cek AV oleh LTE.
          </p>
        </div>
        {canWrite && (
          <button type="button" className="primary" onClick={startCreate}>
            + Tambah Ruangan / Lab
          </button>
        )}
      </div>

      <div className="ops-filters" role="group" aria-label="Filter status survei ruangan">
        <button
          type="button"
          className={effectiveSurveyFilter === "ALL" ? "ops-filter ops-filter-active" : "ops-filter"}
          onClick={() => applyLocalSurveyFilter("ALL")}
        >
          Semua ({venues.length})
        </button>
        {venueSurveyOrder.map((st) => (
          <button
            key={st}
            type="button"
            className={effectiveSurveyFilter === st ? "ops-filter ops-filter-active" : "ops-filter"}
            onClick={() => applyLocalSurveyFilter(st)}
          >
            {venueSurveyLabels[st]} ({venues.filter((v) => v.survey_status === st).length})
          </button>
        ))}
        <button
          type="button"
          className={effectiveSurveyFilter === "NEEDS_AV" ? "ops-filter ops-filter-active" : "ops-filter ops-filter-warn"}
          onClick={() => applyLocalSurveyFilter(effectiveSurveyFilter === "NEEDS_AV" ? "ALL" : "NEEDS_AV")}
        >
          Belum Cek AV ({needsAvCount})
        </button>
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

      <SlideOverDrawer
        open={canWrite && drawerOpen}
        onClose={() => {
          resetForm();
          setDrawerOpen(false);
        }}
        kicker="Matriks Ruangan & AV"
        title={editingId ? "Perbarui Alokasi Ruangan / Lab" : "Tambah Alokasi Ruangan / Lab"}
        subtitle="Catat ruang utama, cadangan, urutan buka 04.00 WIB, Red Zone, TOA, dan hasil cek AV LTE."
        size="lg"
      >
        <form className="ops-drawer-form" onSubmit={handleSubmit}>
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
              <label htmlFor="venue-hmd">Nama Himpunan (HMD)</label>
              <input
                id="venue-hmd"
                maxLength={80}
                value={hmdName}
                onChange={(e) => setHmdName(e.target.value)}
                placeholder="Mis. HMTC / HIMATEKK / HMM / HIMASAKTA"
              />
            </div>
            <div className="field">
              <label htmlFor="venue-prodi">Daftar Program Studi (pisah koma)</label>
              <input
                id="venue-prodi"
                value={studyProgramsText}
                onChange={(e) => setStudyProgramsText(e.target.value)}
                placeholder="Mis. S1 Teknik Informatika, S1 Rekayasa Kecerdasan Artifisial"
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
              <label htmlFor="venue-group-cap">Maks. Peserta per Kloter</label>
              <input
                id="venue-group-cap"
                type="number"
                min={1}
                max={5000}
                value={maxGroupCapacity}
                onChange={(e) => setMaxGroupCapacity(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="venue-maps">Tautan Google Maps Titik Kumpul (opsional)</label>
              <input
                id="venue-maps"
                type="url"
                maxLength={500}
                value={mapsUrl}
                onChange={(e) => setMapsUrl(e.target.value)}
                placeholder="https://maps.app.goo.gl/... atau https://www.google.com/maps/..."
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
            <div className="field">
              <label htmlFor="venue-open-prio">Prioritas Buka 04.00 WIB oleh SFS (1–50)</label>
              <input
                id="venue-open-prio"
                type="number"
                min={1}
                max={50}
                value={openingPriorityOrder}
                onChange={(e) => setOpeningPriorityOrder(e.target.value)}
                placeholder="Mis. 1 = Ruang Utama, 2 = Ruang Panitia"
              />
            </div>
            <div className="field">
              <label htmlFor="venue-mic-count">Jumlah Mikrofon Ruangan</label>
              <input
                id="venue-mic-count"
                type="number"
                min={0}
                max={50}
                value={micCount}
                onChange={(e) => setMicCount(e.target.value)}
              />
            </div>
          </div>

          <div className="ops-check-row">
            <label className="ops-check-pill">
              <input
                type="checkbox"
                checked={avCheckedByLte}
                onChange={(e) => setAvCheckedByLte(e.target.checked)}
              />
              <span>Sudah Dicek AV oleh LTE (Proyektor, Sound, HDMI, Kabel Olor)</span>
            </label>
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
            <label className="ops-check-pill">
              <input
                type="checkbox"
                checked={toaAvailable}
                onChange={(e) => setToaAvailable(e.target.checked)}
              />
              <span>TOA tersedia dari HMD (tidak perlu request LTE)</span>
            </label>
          </div>

          <div className="field">
            <label htmlFor="venue-av-notes">Catatan Cek AV Serah-Terima SFS × LTE (opsional)</label>
            <input
              id="venue-av-notes"
              maxLength={500}
              value={avCheckNotes}
              onChange={(e) => setAvCheckNotes(e.target.value)}
              placeholder="Mis. Proyektor HDMI normal, 2 mic wireless + baterai cadangan, butuh 2 kabel olor 10m."
            />
          </div>

          <div className="field">
            <label htmlFor="venue-red-zone">Catatan Red Zone / Area Terlarang Non-Warga Departemen (opsional)</label>
            <input
              id="venue-red-zone"
              maxLength={1000}
              value={redZoneNotes}
              onChange={(e) => setRedZoneNotes(e.target.value)}
              placeholder="Mis. Lantai 3 area riset tegangan tinggi & ruang server terlarang bagi peserta."
            />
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
              {busyKey === "venue-submit" ? "Menyimpan..." : editingId ? "Simpan Perubahan" : "Simpan Ruangan"}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busyKey !== null}
              onClick={() => {
                resetForm();
                setDrawerOpen(false);
              }}
            >
              Batal
            </button>
          </div>
        </form>
      </SlideOverDrawer>

      {filtered.length === 0 ? (
        <EmptyState
          icon="map"
          title={venues.length === 0 ? "Belum ada data alokasi ruangan & lab" : "Tidak ada ruangan pada filter ini"}
          description={
            venues.length === 0
              ? "Catat ruang utama, cadangan, kapasitas, Red Zone, dan SOP laboratorium departemen ITS untuk Safari Faculty, ODL, TCP, dan Start/End Point."
              : "Ubah filter survei atau matikan filter anomali untuk melihat seluruh ruangan."
          }
          action={
            venues.length === 0 && canWrite ? (
              <button type="button" className="primary" onClick={startCreate}>
                + Tambah Ruangan Pertama
              </button>
            ) : (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setFacultyFilter("ALL");
                  applyLocalSurveyFilter("ALL");
                }}
              >
                Tampilkan Semua Ruangan
              </button>
            )
          }
        />
      ) : (
        <ul className="ops-list">
          {filtered.map((item) => (
            <li key={item.id} className="ops-card">
              <div className="ops-card-head">
                <div>
                  <div className="ops-title-row">
                    <span className="ops-pill ops-pill-zone">{item.faculty_code}</span>
                    {item.opening_priority_order != null && (
                      <span className="ops-pill ops-pill-hmd">Buka #{item.opening_priority_order} (04.00)</span>
                    )}
                    <h3>{item.department_name}</h3>
                    {item.hmd_name && <span className="ops-pill ops-pill-hmd">{item.hmd_name}</span>}
                    <span className="ops-pill ops-pill-neutral">{venueSubEventLabels[item.sub_event_type]}</span>
                  </div>
                  <p className="ops-subtitle">
                    Utama: <strong>{item.primary_room}</strong>
                    {item.backup_room ? ` · Cadangan: ${item.backup_room}` : ""}
                    {item.capacity > 0 ? ` · Kapasitas ${item.capacity.toLocaleString("id-ID")} orang` : ""}
                    {` · Maks ${item.max_group_capacity ?? 50}/kloter`}
                  </p>
                  {item.study_programs && item.study_programs.length > 0 && (
                    <div className="ops-prodi-chips" aria-label="Daftar program studi">
                      {item.study_programs.map((prodi) => (
                        <span key={prodi} className="ops-prodi-chip">{prodi}</span>
                      ))}
                    </div>
                  )}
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
                  <span className={`ops-pill ${item.toa_available ? "ops-pill-approved" : "ops-pill-not_started"}`}>
                    {item.toa_available ? "TOA HMD ✓" : "Perlu TOA LTE"}
                  </span>
                  {needsLteAvCheck(item) ? (
                    <span className="ops-pill ops-pill-danger">Belum Dicek AV oleh LTE</span>
                  ) : item.av_checked_by_lte ? (
                    <span className="ops-pill ops-pill-approved">AV LTE OK ✓ ({item.mic_count ?? 2} mic)</span>
                  ) : (
                    <span className="ops-pill ops-pill-neutral">{item.mic_count ?? 2} mic</span>
                  )}
                </div>
              </div>

              {item.av_check_notes && (
                <p className="ops-note">
                  <strong>Cek AV LTE:</strong> {item.av_check_notes}
                  {item.av_checked_at ? ` · ${formatWibSchedule(item.av_checked_at)}` : ""}
                </p>
              )}

              {item.red_zone_notes && (
                <p className="ops-redzone-alert">
                  <strong>Red Zone:</strong> {item.red_zone_notes}
                </p>
              )}
              {item.lab_sop_notes && <p className="ops-note">SOP Lab: {item.lab_sop_notes}</p>}

              <div className="ops-card-foot">
                <div className="ops-links">
                  <span className="field-hint">
                    {item.surveyed_at ? `Disurvei: ${formatWibSchedule(item.surveyed_at)}` : "Belum disurvei"}
                  </span>
                  {item.maps_url && isValidGoogleMapsUrl(item.maps_url) && (
                    <a className="workspace-link" href={item.maps_url} target="_blank" rel="noreferrer">
                      Titik Kumpul Maps ↗
                    </a>
                  )}
                </div>
                <div className="ops-actions">
                  {canWrite && needsLteAvCheck(item) && (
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
                            hmd_name: item.hmd_name ?? null,
                            study_programs: item.study_programs ?? [],
                            sub_event_type: item.sub_event_type,
                            primary_room: item.primary_room,
                            backup_room: item.backup_room,
                            capacity: item.capacity,
                            max_group_capacity: item.max_group_capacity ?? 50,
                            can_enter_lab: item.can_enter_lab,
                            requires_ppe: item.requires_ppe,
                            toa_available: item.toa_available ?? false,
                            maps_url: item.maps_url ?? null,
                            red_zone_notes: item.red_zone_notes ?? null,
                            lab_sop_notes: item.lab_sop_notes,
                            opening_priority_order: item.opening_priority_order ?? null,
                            av_checked_by_lte: true,
                            mic_count: item.mic_count ?? 2,
                            av_check_notes: item.av_check_notes ?? null,
                            survey_status: item.survey_status,
                          },
                          `venue-av-${item.id}`,
                          `AV ruangan ${item.department_name} ditandai sudah dicek oleh LTE.`,
                        )
                      }
                    >
                      ✓ Tandai AV Dicek LTE
                    </button>
                  )}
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
                            hmd_name: item.hmd_name ?? null,
                            study_programs: item.study_programs ?? [],
                            sub_event_type: item.sub_event_type,
                            primary_room: item.primary_room,
                            backup_room: item.backup_room,
                            capacity: item.capacity,
                            max_group_capacity: item.max_group_capacity ?? 50,
                            can_enter_lab: item.can_enter_lab,
                            requires_ppe: item.requires_ppe,
                            toa_available: item.toa_available ?? false,
                            maps_url: item.maps_url ?? null,
                            red_zone_notes: item.red_zone_notes ?? null,
                            lab_sop_notes: item.lab_sop_notes,
                            opening_priority_order: item.opening_priority_order ?? null,
                            av_checked_by_lte: item.av_checked_by_lte ?? false,
                            mic_count: item.mic_count ?? 2,
                            av_check_notes: item.av_check_notes ?? null,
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
  externalStakeholderFilter = "ALL",
  onClearExternalAnomaly,
}: {
  stakeholders: StakeholderEntry[];
  sessions: AssistanceSession[];
  canWrite: boolean;
  canDelete: boolean;
  busyKey: string | null;
  saveEntity: SaveEntityFn;
  onError: (msg: string) => void;
  externalStakeholderFilter?: "ALL" | "ESCALATION" | "OVER_QUOTA";
  onClearExternalAnomaly?: () => void;
}) {
  // Assistance session drawer state
  const [assistDrawerOpen, setAssistDrawerOpen] = useState(false);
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

  // Stakeholder directory drawer state
  const [stDrawerOpen, setStDrawerOpen] = useState(false);
  const [stId, setStId] = useState<string | null>(null);
  const [stRole, setStRole] = useState<StakeholderRoleType>("DOSEN_ODL");
  const [stFullName, setStFullName] = useState("");
  const [stFaculty, setStFaculty] = useState("FTEIC");
  const [stDeptOrg, setStDeptOrg] = useState("");
  const [stSubEvent, setStSubEvent] = useState<StakeholderSubEventType>("ODL");
  const [stContactStatus, setStContactStatus] = useState<StakeholderContactStatus>("BELUM_DIHUBUNGI");
  const [stInvitationUrl, setStInvitationUrl] = useState("");
  const [stMaterialPptUrl, setStMaterialPptUrl] = useState("");
  const [stBackupAvailable, setStBackupAvailable] = useState(false);
  const [stPrepostQuizUrl, setStPrepostQuizUrl] = useState("");
  const [stQuizReady, setStQuizReady] = useState(false);
  const [stRespStatus, setStRespStatus] = useState<ResponsivenessStatus>("RESPONSIF");
  const [stConnectorLabel, setStConnectorLabel] = useState("");
  const [stDelegationQuota, setStDelegationQuota] = useState("7");
  const [stConfirmedDelegates, setStConfirmedDelegates] = useState("0");
  const [stNotes, setStNotes] = useState("");
  const [stFilter, setStFilter] = useState<"ALL" | "ESCALATION" | "OVER_QUOTA">(externalStakeholderFilter);

  useEffect(() => {
    if (externalStakeholderFilter !== "ALL") {
      setStFilter(externalStakeholderFilter);
    }
  }, [externalStakeholderFilter]);

  const effectiveStFilter =
    externalStakeholderFilter !== "ALL" ? externalStakeholderFilter : stFilter;

  const escalationCount = useMemo(
    () => stakeholders.filter((st) => st.responsiveness_status === "BUTUH_ESKALASI_INTERNAL").length,
    [stakeholders],
  );
  const overQuotaCount = useMemo(
    () =>
      stakeholders.filter(
        (st) => computeDelegationOverQuota(st.delegation_quota, st.confirmed_delegates_count).isOverQuota,
      ).length,
    [stakeholders],
  );
  const filteredStakeholders = useMemo(() => {
    return stakeholders.filter((st) => {
      if (effectiveStFilter === "ESCALATION") return st.responsiveness_status === "BUTUH_ESKALASI_INTERNAL";
      if (effectiveStFilter === "OVER_QUOTA") {
        return computeDelegationOverQuota(st.delegation_quota, st.confirmed_delegates_count).isOverQuota;
      }
      return true;
    });
  }, [stakeholders, effectiveStFilter]);

  function applyLocalStFilter(next: "ALL" | "ESCALATION" | "OVER_QUOTA") {
    if (externalStakeholderFilter !== "ALL" && next !== externalStakeholderFilter) {
      onClearExternalAnomaly?.();
    }
    setStFilter(next);
  }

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

  function startCreateAssist() {
    resetAssistForm();
    setAssistDrawerOpen(true);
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
    setAssistDrawerOpen(true);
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
      setAssistDrawerOpen(false);
    }
  }

  function resetStForm() {
    setStId(null);
    setStRole("DOSEN_ODL");
    setStFullName("");
    setStFaculty("FTEIC");
    setStDeptOrg("");
    setStSubEvent("ODL");
    setStContactStatus("BELUM_DIHUBUNGI");
    setStInvitationUrl("");
    setStMaterialPptUrl("");
    setStBackupAvailable(false);
    setStPrepostQuizUrl("");
    setStQuizReady(false);
    setStRespStatus("RESPONSIF");
    setStConnectorLabel("");
    setStDelegationQuota("7");
    setStConfirmedDelegates("0");
    setStNotes("");
  }

  function startCreateStakeholder() {
    resetStForm();
    setStDrawerOpen(true);
  }

  function startEditStakeholder(item: StakeholderEntry) {
    setStId(item.id);
    setStRole(item.role_type);
    setStFullName(item.full_name_with_title);
    setStFaculty(item.faculty_code);
    setStDeptOrg(item.department_or_org);
    setStSubEvent(item.sub_event_type);
    const derivedContact: StakeholderContactStatus =
      item.contact_status ??
      (item.confirmation_status === "TERKONFIRMASI"
        ? "KONFIRMASI_HADIR"
        : item.confirmation_status === "BERHALANGAN"
          ? "PERLU_BACKUP"
          : item.confirmation_status);
    setStContactStatus(derivedContact);
    setStInvitationUrl(item.invitation_letter_url ?? "");
    setStMaterialPptUrl(item.material_ppt_url ?? "");
    setStBackupAvailable(item.backup_speaker_available ?? false);
    setStPrepostQuizUrl(item.prepost_quiz_url ?? "");
    setStQuizReady(item.quiz_ready ?? false);
    setStRespStatus(item.responsiveness_status ?? "RESPONSIF");
    setStConnectorLabel(item.internal_connector_label ?? "");
    setStDelegationQuota(String(item.delegation_quota ?? 7));
    setStConfirmedDelegates(String(item.confirmed_delegates_count ?? 0));
    setStNotes(item.notes ?? "");
    setStDrawerOpen(true);
  }

  async function handleStSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isValidProofUrl(stInvitationUrl)) {
      onError("Tautan surat undangan/TOR harus menggunakan HTTPS Google Drive, Docs, atau Canva.");
      return;
    }
    if (!isValidProofUrl(stMaterialPptUrl)) {
      onError("Tautan PPT materi harus menggunakan HTTPS Google Drive, Docs, atau Canva.");
      return;
    }
    if (!isValidQuizOrDocUrl(stPrepostQuizUrl)) {
      onError("Tautan bank soal Pre/Post-Test harus menggunakan HTTPS Google Drive/Docs/Forms, Canva, atau Wooclap.");
      return;
    }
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
        contact_status: stContactStatus,
        invitation_letter_url: stInvitationUrl.trim() || null,
        material_ppt_url: stMaterialPptUrl.trim() || null,
        backup_speaker_available: stBackupAvailable,
        prepost_quiz_url: stPrepostQuizUrl.trim() || null,
        quiz_ready: stQuizReady,
        responsiveness_status: stRespStatus,
        internal_connector_label: stConnectorLabel.trim() || null,
        delegation_quota: Math.max(0, Number(stDelegationQuota) || 0),
        confirmed_delegates_count: Math.max(0, Number(stConfirmedDelegates) || 0),
        notes: stNotes.trim() || null,
      },
      "st-submit",
      stId ? "Data stakeholder & materi ODL diperbarui." : "Stakeholder ditambahkan ke direktori.",
    );
    if (ok) {
      resetStForm();
      setStDrawerOpen(false);
    }
  }

  return (
    <section id="ops-panel-asistensi" role="tabpanel" aria-labelledby="ops-tab-asistensi" className="ops-panel">
      {/* Bagian 1: Direktori Stakeholder & Materi Narasumber ODL */}
      <div className="ops-panel-head">
        <div>
          <h2>Direktori Stakeholder &amp; Kesiapan Materi ODL</h2>
          <p className="field-hint">
            Pantau gelar resmi surat/sertifikat, status kontak, kuota delegasi HMD, eskalasi internal, PPT materi operator LTE, dan bank soal Pre/Post-Test.
          </p>
        </div>
        {canWrite && (
          <div className="ops-head-actions">
            <button type="button" className="primary" onClick={startCreateStakeholder}>
              + Tambah Stakeholder
            </button>
            <button type="button" className="secondary" onClick={startCreateAssist}>
              + Jadwalkan Asistensi
            </button>
          </div>
        )}
      </div>

      <div className="ops-filters" role="group" aria-label="Filter eskalasi dan kuota delegasi stakeholder">
        <button
          type="button"
          className={effectiveStFilter === "ALL" ? "ops-filter ops-filter-active" : "ops-filter"}
          onClick={() => applyLocalStFilter("ALL")}
        >
          Semua Stakeholder ({stakeholders.length})
        </button>
        <button
          type="button"
          className={effectiveStFilter === "ESCALATION" ? "ops-filter ops-filter-active" : "ops-filter ops-filter-warn"}
          onClick={() => applyLocalStFilter(effectiveStFilter === "ESCALATION" ? "ALL" : "ESCALATION")}
        >
          Perlu Eskalasi Internal ({escalationCount})
        </button>
        <button
          type="button"
          className={effectiveStFilter === "OVER_QUOTA" ? "ops-filter ops-filter-active" : "ops-filter ops-filter-warn"}
          onClick={() => applyLocalStFilter(effectiveStFilter === "OVER_QUOTA" ? "ALL" : "OVER_QUOTA")}
        >
          Over-Quota Delegasi ({overQuotaCount})
        </button>
      </div>

      {filteredStakeholders.length === 0 ? (
        <EmptyState
          icon="users"
          title={
            stakeholders.length === 0
              ? "Belum ada stakeholder tercatat di direktori"
              : "Tidak ada stakeholder yang cocok dengan filter ini"
          }
          description={
            stakeholders.length === 0
              ? "Lengkapi daftar Dekan, Dosen ODL, dan perwakilan HMD/BEM-F sebagai acuan penulisan surat, sertifikat, dan kesiapan materi."
              : "Semua lembaga yang terpantau dalam kondisi normal atau klik tombol di bawah untuk menampilkan seluruh direktori."
          }
          action={
            stakeholders.length === 0 && canWrite ? (
              <button type="button" className="primary" onClick={startCreateStakeholder}>
                + Tambah Stakeholder Pertama
              </button>
            ) : (
              <button type="button" className="secondary" onClick={() => applyLocalStFilter("ALL")}>
                Tampilkan Semua Stakeholder
              </button>
            )
          }
        />
      ) : (
        <ul className="ops-list">
          {filteredStakeholders.map((item) => {
            const contactState: StakeholderContactStatus =
              item.contact_status ??
              (item.confirmation_status === "TERKONFIRMASI"
                ? "KONFIRMASI_HADIR"
                : item.confirmation_status === "BERHALANGAN"
                  ? "PERLU_BACKUP"
                  : item.confirmation_status);
            const quotaEval = computeDelegationOverQuota(item.delegation_quota, item.confirmed_delegates_count);
            const respState = item.responsiveness_status ?? "RESPONSIF";
            return (
              <li key={item.id} className="ops-card">
                <div className="ops-card-head">
                  <div>
                    <div className="ops-title-row">
                      <span className="ops-pill ops-pill-zone">{item.faculty_code}</span>
                      <h3>{item.full_name_with_title}</h3>
                    </div>
                    <p className="field-hint">
                      {stakeholderRoleLabels[item.role_type]} · {item.department_or_org} · {stakeholderSubEventLabels[item.sub_event_type]}
                      {` · Delegasi ${quotaEval.confirmed}/${quotaEval.quota}`}
                      {item.internal_connector_label ? ` · Penghubung: ${item.internal_connector_label}` : ""}
                    </p>
                  </div>
                  <div className="ops-badges">
                    <span
                      className={`ops-pill ${
                        contactState === "KONFIRMASI_HADIR"
                          ? "ops-pill-approved"
                          : contactState === "PERLU_BACKUP"
                            ? "ops-pill-ppe"
                            : contactState === "DIHUBUNGI"
                              ? "ops-pill-in_progress"
                              : "ops-pill-not_started"
                      }`}
                    >
                      {stakeholderContactLabels[contactState] ?? stakeholderConfirmationLabels[item.confirmation_status]}
                    </span>
                    {respState === "BUTUH_ESKALASI_INTERNAL" && (
                      <span className="ops-pill ops-pill-danger">Perlu Eskalasi Internal</span>
                    )}
                    {respState === "LAMBAT" && (
                      <span className="ops-pill ops-pill-ppe">Respons Lambat</span>
                    )}
                    {quotaEval.isOverQuota && (
                      <span className="ops-pill ops-pill-danger">
                        Over-Quota (+{quotaEval.excessCount})
                      </span>
                    )}
                    {item.backup_speaker_available && (
                      <span className="ops-pill ops-pill-zone">Backup HMD Siap</span>
                    )}
                    {item.quiz_ready && (
                      <span className="ops-pill ops-pill-approved">Pre/Post-Test Siap ✓</span>
                    )}
                  </div>
                </div>
                {item.notes && <p className="ops-note">{item.notes}</p>}
                <div className="ops-card-foot">
                  <div className="ops-links">
                    {item.invitation_letter_url && isValidProofUrl(item.invitation_letter_url) && (
                      <a className="workspace-link" href={item.invitation_letter_url} target="_blank" rel="noreferrer">
                        Surat Undangan/TOR ↗
                      </a>
                    )}
                    {item.material_ppt_url && isValidProofUrl(item.material_ppt_url) && (
                      <a className="workspace-link" href={item.material_ppt_url} target="_blank" rel="noreferrer">
                        PPT Materi ↗
                      </a>
                    )}
                    {item.prepost_quiz_url && isValidQuizOrDocUrl(item.prepost_quiz_url) && (
                      <a className="workspace-link" href={item.prepost_quiz_url} target="_blank" rel="noreferrer">
                        Bank Soal Pre/Post ↗
                      </a>
                    )}
                    {!item.invitation_letter_url && !item.material_ppt_url && !item.prepost_quiz_url && (
                      <span className="field-hint">Diperbarui oleh {item.updated_by ?? "panitia"}</span>
                    )}
                  </div>
                  {(canWrite || canDelete) && (
                    <div className="ops-actions">
                      {canWrite && (
                        <button type="button" className="secondary ops-btn-sm" disabled={busyKey !== null} onClick={() => startEditStakeholder(item)}>
                          Ubah / Materi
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
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Bagian 2: Readiness Asistensi HMD / BEM-F */}
      <div className="ops-divider" />

      <div className="ops-panel-head">
        <div>
          <h3>Readiness Asistensi HMD &amp; BEM-F ({sessions.length})</h3>
          <p className="field-hint">
            Pantau jadwal asistensi, kuorum wajib minimal 1 Staffli + 5 PIC lintas sub-event (PR, ODL, TCP, Start/End Point, Safari Faculty), PPT Canva, dan notulensi.
          </p>
        </div>
        {canWrite && (
          <button type="button" className="secondary" onClick={startCreateAssist}>
            + Jadwalkan Asistensi
          </button>
        )}
      </div>

      {sessions.length === 0 ? (
        <EmptyState
          icon="calendar"
          title="Belum ada sesi asistensi HMD/BEM-F tercatat"
          description="Jadwalkan asistensi seluruh HMD & BEM-F untuk menyelaraskan teknis 4 sub-event Central Event."
          action={
            canWrite ? (
              <button type="button" className="secondary" onClick={startCreateAssist}>
                + Jadwalkan Asistensi Pertama
              </button>
            ) : undefined
          }
        />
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

      {/* Drawer Form Stakeholder */}
      <SlideOverDrawer
        open={canWrite && stDrawerOpen}
        onClose={() => {
          resetStForm();
          setStDrawerOpen(false);
        }}
        kicker="Direktori Stakeholder"
        title={stId ? "Perbarui Data Stakeholder & Materi" : "Tambah Stakeholder Resmi"}
        subtitle="Catat gelar resmi, status kontak, kuota delegasi HMD, eskalasi internal, PPT materi, dan tautan bank soal Pre/Post-Test."
        size="lg"
      >
        <form className="ops-drawer-form" onSubmit={handleStSubmit}>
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
              <label htmlFor="st-status">Status Kontak Narasumber</label>
              <select
                id="st-status"
                value={stContactStatus}
                onChange={(e) => setStContactStatus(e.target.value as StakeholderContactStatus)}
              >
                {stakeholderContactOrder.map((c) => (
                  <option key={c} value={c}>{stakeholderContactLabels[c]}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="st-inv-url">Tautan Surat Undangan / TOR (Drive / Docs / Canva)</label>
              <input
                id="st-inv-url"
                type="url"
                maxLength={500}
                value={stInvitationUrl}
                onChange={(e) => setStInvitationUrl(e.target.value)}
                placeholder="https://drive.google.com/file/d/..."
              />
            </div>
            <div className="field">
              <label htmlFor="st-ppt-url">Tautan PPT Materi Dosen/HMD/Dekan (Drive / Canva)</label>
              <input
                id="st-ppt-url"
                type="url"
                maxLength={500}
                value={stMaterialPptUrl}
                onChange={(e) => setStMaterialPptUrl(e.target.value)}
                placeholder="https://drive.google.com/file/d/... atau https://www.canva.com/..."
              />
            </div>
            <div className="field">
              <label htmlFor="st-quiz-url">Tautan Bank Soal Pre/Post-Test / Wooclap (opsional)</label>
              <input
                id="st-quiz-url"
                type="url"
                maxLength={500}
                value={stPrepostQuizUrl}
                onChange={(e) => setStPrepostQuizUrl(e.target.value)}
                placeholder="https://docs.google.com/forms/... atau https://app.wooclap.com/..."
              />
            </div>
            <div className="field">
              <label htmlFor="st-resp">Responsivitas Komunikasi</label>
              <select
                id="st-resp"
                value={stRespStatus}
                onChange={(e) => setStRespStatus(e.target.value as ResponsivenessStatus)}
              >
                {responsivenessStatusOrder.map((st) => (
                  <option key={st} value={st}>
                    {responsivenessStatusLabels[st]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="st-connector">Penghubung Internal ke HMD/Lembaga (opsional)</label>
              <input
                id="st-connector"
                maxLength={140}
                value={stConnectorLabel}
                onChange={(e) => setStConnectorLabel(e.target.value)}
                placeholder="Mis. Staffli Safari Faculty (warga HMTC)"
              />
            </div>
            <div className="field">
              <label htmlFor="st-quota">Kuota Delegasi (baku HMD: 7, Gathering: 2)</label>
              <input
                id="st-quota"
                type="number"
                min={0}
                max={200}
                value={stDelegationQuota}
                onChange={(e) => setStDelegationQuota(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="st-confirmed">Delegasi Terkonfirmasi Hadir</label>
              <input
                id="st-confirmed"
                type="number"
                min={0}
                max={500}
                value={stConfirmedDelegates}
                onChange={(e) => setStConfirmedDelegates(e.target.value)}
              />
            </div>
          </div>

          <div className="ops-check-row">
            <label className="ops-check-pill">
              <input
                type="checkbox"
                checked={stBackupAvailable}
                onChange={(e) => setStBackupAvailable(e.target.checked)}
              />
              <span>HMD siap menjadi pembicara backup jika dosen berhalangan</span>
            </label>
            <label className="ops-check-pill">
              <input
                type="checkbox"
                checked={stQuizReady}
                onChange={(e) => setStQuizReady(e.target.checked)}
              />
              <span>Bank soal Pre/Post-Test &amp; Wooclap departemen sudah siap</span>
            </label>
          </div>
          <div className="field">
            <label htmlFor="st-notes">Catatan Protokol / Sertifikat (opsional)</label>
            <input id="st-notes" maxLength={500} value={stNotes} onChange={(e) => setStNotes(e.target.value)} placeholder="Mis. Ejaan gelar sudah diverifikasi sekretariat departemen." />
          </div>
          <div className="ops-form-actions">
            <button type="submit" className="primary" disabled={busyKey !== null}>
              {busyKey === "st-submit" ? "Menyimpan..." : stId ? "Simpan Perubahan" : "Simpan Stakeholder"}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busyKey !== null}
              onClick={() => {
                resetStForm();
                setStDrawerOpen(false);
              }}
            >
              Batal
            </button>
          </div>
        </form>
      </SlideOverDrawer>

      {/* Drawer Form Asistensi HMD / BEM-F */}
      <SlideOverDrawer
        open={canWrite && assistDrawerOpen}
        onClose={() => {
          resetAssistForm();
          setAssistDrawerOpen(false);
        }}
        kicker="Readiness Asistensi"
        title={assistId ? "Perbarui Sesi Asistensi" : "Jadwalkan Asistensi HMD / BEM-F"}
        subtitle="Pastikan kuorum minimal 1 Staffli + 5 PIC lintas sub-event hadir dan PPT/notulensi tertaut."
        size="lg"
      >
        <form className="ops-drawer-form" onSubmit={handleAssistSubmit}>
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
              {busyKey === "assist-submit" ? "Menyimpan..." : assistId ? "Simpan Perubahan" : "Simpan Asistensi"}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busyKey !== null}
              onClick={() => {
                resetAssistForm();
                setAssistDrawerOpen(false);
              }}
            >
              Batal
            </button>
          </div>
        </form>
      </SlideOverDrawer>
    </section>
  );
}
