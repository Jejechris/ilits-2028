"use client";

import { useActionState, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FormNotice } from "@/components/form-notice";
import {
  corridorSideLabels,
  corridorSides,
  mobilizationStatusLabels,
  mobilizationStatuses,
  mobilizationTransportLabels,
  mobilizationTransportModes,
  planVariantLabels,
  planVariants,
  playbookCategories,
  playbookCategoryLabels,
  playbookSeverities,
  playbookSeverityLabels,
  type ContingencyPlaybookItem,
  type EventScope,
  type FieldZoneItem,
  type MobilizationStatus,
  type MobilizationWaveItem,
  type PlanVariant,
  type PlaybookCategory,
  type PlaybookSeverity,
} from "@/modules/events/types";
import { saveFieldZone, saveMobilizationWave, savePlaybook } from "./actions";

function ActivatePlanButton({
  scope,
  plan,
}: {
  scope: EventScope;
  plan: PlanVariant;
}) {
  const [state, action, pending] = useActionState(saveFieldZone.bind(null, scope), {});
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const lastRefreshed = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!state.message || lastRefreshed.current === state.attempt) return;
    lastRefreshed.current = state.attempt;
    startTransition(() => router.refresh());
  }, [state.message, state.attempt, router]);

  return (
    <form action={action} className="inline-form">
      <input type="hidden" name="action" value="ACTIVATE_PLAN" />
      <input type="hidden" name="plan_variant" value={plan} />
      <button type="submit" className="primary" disabled={pending || refreshing}>
        {pending ? "Mengaktifkan..." : `Aktifkan ${planVariantLabels[plan]}`}
      </button>
      <FormNotice error={state.error} message={state.message} revision={state.attempt} />
    </form>
  );
}

function FieldZoneForm({
  scope,
  members,
  item,
  submitLabel,
}: {
  scope: EventScope;
  members: Array<{ id: string; label: string }>;
  item?: FieldZoneItem;
  submitLabel: string;
}) {
  const [state, action, pending] = useActionState(saveFieldZone.bind(null, scope), {});
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const lastRefreshed = useRef<number | undefined>(undefined);
  const id = useId();

  useEffect(() => {
    if (!state.message || lastRefreshed.current === state.attempt) return;
    lastRefreshed.current = state.attempt;
    startTransition(() => router.refresh());
  }, [state.message, state.attempt, router]);

  return (
    <form action={action} className="vip-inline-form">
      <input type="hidden" name="action" value="SAVE" />
      {item && <input type="hidden" name="id" value={item.id} />}
      <div className="vip-inline-fields">
        <div className="team-field">
          <label htmlFor={`${id}-code`}>Kode Wilayah</label>
          <input
            id={`${id}-code`}
            name="zone_code"
            required
            maxLength={32}
            defaultValue={state.values?.zone_code ?? item?.zone_code ?? "WILAYAH-1"}
            placeholder="WILAYAH-1"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-name`}>Nama Klaster Geografis</label>
          <input
            id={`${id}-name`}
            name="zone_name"
            required
            maxLength={140}
            defaultValue={state.values?.zone_name ?? item?.zone_name ?? ""}
            placeholder="Mis. Klaster SI & IF — Tower 2"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-plan`}>Varian Plan</label>
          <select
            id={`${id}-plan`}
            name="plan_variant"
            defaultValue={state.values?.plan_variant ?? item?.plan_variant ?? "PLAN_A"}
          >
            {planVariants.map((variant) => (
              <option key={variant} value={variant}>{planVariantLabels[variant]}</option>
            ))}
          </select>
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-pic-id`}>PIC Wilayah (Anggota)</label>
          <select
            id={`${id}-pic-id`}
            name="pic_profile_id"
            defaultValue={state.values?.pic_profile_id ?? item?.pic_profile_id ?? ""}
          >
            <option value="">Isi nama manual / belum ditugaskan</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </select>
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-pic-label`}>Label PIC / Pos Komando (opsional)</label>
          <input
            id={`${id}-pic-label`}
            name="pic_label"
            maxLength={120}
            defaultValue={state.values?.pic_label ?? item?.pic_label ?? ""}
            placeholder="Mis. Koordinator Wilayah 1 (HT Ch. 3)"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-depts`}>Daftar Departemen (pisah koma)</label>
          <input
            id={`${id}-depts`}
            name="departments"
            defaultValue={state.values?.departments ?? (item?.departments ?? []).join(", ")}
            placeholder="Teknik Informatika, Sistem Informasi, Teknologi Informasi"
          />
        </div>
      </div>
      <div className="team-field">
        <label htmlFor={`${id}-notes`}>Catatan Kontingensi / Alternatif Plan (opsional)</label>
        <input
          id={`${id}-notes`}
          name="contingency_notes"
          maxLength={1000}
          defaultValue={state.values?.contingency_notes ?? item?.contingency_notes ?? ""}
          placeholder="Mis. Plan B: simulasi Tinkercad / pemindahan ke TW3 jika lab hujan atau penuh."
        />
      </div>
      <FormNotice error={state.error} message={state.message} revision={state.attempt} />
      <button type="submit" className="primary" disabled={pending || refreshing}>
        {pending ? "Menyimpan..." : submitLabel}
      </button>
    </form>
  );
}

function WaveQuickStatusForm({
  scope,
  wave,
  targetStatus,
  label,
}: {
  scope: EventScope;
  wave: MobilizationWaveItem;
  targetStatus: MobilizationStatus;
  label: string;
}) {
  const [state, action, pending] = useActionState(saveMobilizationWave.bind(null, scope), {});
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const lastRefreshed = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!state.message || lastRefreshed.current === state.attempt) return;
    lastRefreshed.current = state.attempt;
    startTransition(() => router.refresh());
  }, [state.message, state.attempt, router]);

  return (
    <form action={action} className="inline-form">
      <input type="hidden" name="action" value="UPDATE_STATUS" />
      <input type="hidden" name="id" value={wave.id} />
      <input type="hidden" name="status" value={targetStatus} />
      <button
        type="submit"
        className={targetStatus === "TERHAMBAT" ? "secondary" : "primary"}
        disabled={pending || refreshing || wave.status === targetStatus}
      >
        {pending ? "..." : label}
      </button>
      {state.error && <FormNotice error={state.error} revision={state.attempt} />}
    </form>
  );
}

function MobilizationWaveForm({
  scope,
  item,
  submitLabel,
}: {
  scope: EventScope;
  item?: MobilizationWaveItem;
  submitLabel: string;
}) {
  const [state, action, pending] = useActionState(saveMobilizationWave.bind(null, scope), {});
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const lastRefreshed = useRef<number | undefined>(undefined);
  const id = useId();

  useEffect(() => {
    if (!state.message || lastRefreshed.current === state.attempt) return;
    lastRefreshed.current = state.attempt;
    startTransition(() => router.refresh());
  }, [state.message, state.attempt, router]);

  return (
    <form action={action} className="vip-inline-form">
      <input type="hidden" name="action" value="SAVE" />
      {item && <input type="hidden" name="id" value={item.id} />}
      <div className="vip-inline-fields">
        <div className="team-field">
          <label htmlFor={`${id}-order`}>Urutan Gelombang</label>
          <input
            id={`${id}-order`}
            name="wave_order"
            type="number"
            min={1}
            max={200}
            required
            defaultValue={state.values?.wave_order ?? String(item?.wave_order ?? 1)}
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-corridor`}>Sisi Koridor (Jalur Gaza)</label>
          <select
            id={`${id}-corridor`}
            name="corridor_side"
            defaultValue={state.values?.corridor_side ?? item?.corridor_side ?? "KANAN"}
          >
            {corridorSides.map((c) => (
              <option key={c} value={c}>{corridorSideLabels[c]}</option>
            ))}
          </select>
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-fac`}>Fakultas</label>
          <input
            id={`${id}-fac`}
            name="faculty_code"
            required
            maxLength={32}
            defaultValue={state.values?.faculty_code ?? item?.faculty_code ?? "FTEIC"}
            placeholder="FTEIC / FTIRS / FTK"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-dcount`}>Jumlah Departemen</label>
          <input
            id={`${id}-dcount`}
            name="department_count"
            type="number"
            min={1}
            max={50}
            required
            defaultValue={state.values?.department_count ?? String(item?.department_count ?? 1)}
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-origin`}>Titik Keberangkatan</label>
          <input
            id={`${id}-origin`}
            name="origin_point"
            required
            maxLength={160}
            defaultValue={state.values?.origin_point ?? item?.origin_point ?? ""}
            placeholder="Mis. Bundaran ITS / Tower 2"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-dest`}>Titik Tujuan</label>
          <input
            id={`${id}-dest`}
            name="destination_point"
            required
            maxLength={160}
            defaultValue={state.values?.destination_point ?? item?.destination_point ?? "Graha ITS / Final Show"}
            placeholder="Graha ITS / Final Show"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-mode`}>Moda Transportasi</label>
          <select
            id={`${id}-mode`}
            name="transport_mode"
            defaultValue={state.values?.transport_mode ?? item?.transport_mode ?? "JALAN_KAKI"}
          >
            {mobilizationTransportModes.map((m) => (
              <option key={m} value={m}>{mobilizationTransportLabels[m]}</option>
            ))}
          </select>
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-units`}>Jumlah Unit Kerkil / Bus</label>
          <input
            id={`${id}-units`}
            name="vehicle_units"
            type="number"
            min={0}
            max={100}
            defaultValue={state.values?.vehicle_units ?? String(item?.vehicle_units ?? 0)}
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-start`}>Jadwal Berangkat (WIB)</label>
          <input
            id={`${id}-start`}
            name="scheduled_start"
            maxLength={32}
            defaultValue={state.values?.scheduled_start ?? item?.scheduled_start ?? ""}
            placeholder="Mis. 14:30 WIB"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-end`}>Estimasi Tiba (WIB)</label>
          <input
            id={`${id}-end`}
            name="scheduled_end"
            maxLength={32}
            defaultValue={state.values?.scheduled_end ?? item?.scheduled_end ?? ""}
            placeholder="Mis. 14:55 WIB"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-status`}>Status Gelombang</label>
          <select
            id={`${id}-status`}
            name="status"
            defaultValue={state.values?.status ?? item?.status ?? "BELUM_BERANGKAT"}
          >
            {mobilizationStatuses.map((st) => (
              <option key={st} value={st}>{mobilizationStatusLabels[st]}</option>
            ))}
          </select>
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-notes`}>Catatan Lapangan (opsional)</label>
          <input
            id={`${id}-notes`}
            name="field_notes"
            maxLength={500}
            defaultValue={state.values?.field_notes ?? item?.field_notes ?? ""}
            placeholder="Mis. Prioritas koridor kanan untuk peserta dari Manyar"
          />
        </div>
      </div>
      <FormNotice error={state.error} message={state.message} revision={state.attempt} />
      <button type="submit" className="primary" disabled={pending || refreshing}>
        {pending ? "Menyimpan..." : submitLabel}
      </button>
    </form>
  );
}

function PlaybookForm({
  scope,
  item,
  submitLabel,
}: {
  scope: EventScope;
  item?: ContingencyPlaybookItem;
  submitLabel: string;
}) {
  const [state, action, pending] = useActionState(savePlaybook.bind(null, scope), {});
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const lastRefreshed = useRef<number | undefined>(undefined);
  const id = useId();

  useEffect(() => {
    if (!state.message || lastRefreshed.current === state.attempt) return;
    lastRefreshed.current = state.attempt;
    startTransition(() => router.refresh());
  }, [state.message, state.attempt, router]);

  return (
    <form action={action} className="vip-inline-form">
      <input type="hidden" name="action" value="SAVE" />
      {item && <input type="hidden" name="id" value={item.id} />}
      <div className="vip-inline-fields">
        <div className="team-field">
          <label htmlFor={`${id}-cat`}>Kategori Risiko</label>
          <select
            id={`${id}-cat`}
            name="category"
            defaultValue={state.values?.category ?? item?.category ?? "NARASUMBER"}
          >
            {playbookCategories.map((cat) => (
              <option key={cat} value={cat}>{playbookCategoryLabels[cat]}</option>
            ))}
          </select>
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-sev`}>Tingkat Keparahan</label>
          <select
            id={`${id}-sev`}
            name="severity"
            defaultValue={state.values?.severity ?? item?.severity ?? "HIGH"}
          >
            {playbookSeverities.map((sev) => (
              <option key={sev} value={sev}>{playbookSeverityLabels[sev]}</option>
            ))}
          </select>
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-owner`}>Divisi Eksekutor</label>
          <input
            id={`${id}-owner`}
            name="owner_division"
            required
            maxLength={80}
            defaultValue={state.values?.owner_division ?? item?.owner_division ?? ""}
            placeholder="Mis. PR + HMD / CE + SFS / LTE + MEDIC"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-esc`}>Jabatan Eskalasi (tanpa nomor HP)</label>
          <input
            id={`${id}-esc`}
            name="escalation_contact_role"
            maxLength={120}
            defaultValue={state.values?.escalation_contact_role ?? item?.escalation_contact_role ?? ""}
            placeholder="Mis. Koordinator Lapangan Central Event (HT Ch. 1)"
          />
        </div>
      </div>
      <div className="team-field">
        <label htmlFor={`${id}-trigger`}>Skenario Pemicu (Worst-Case)</label>
        <input
          id={`${id}-trigger`}
          name="trigger_scenario"
          required
          maxLength={240}
          defaultValue={state.values?.trigger_scenario ?? item?.trigger_scenario ?? ""}
          placeholder="Mis. Dosen ODL terlambat > 10 menit tanpa kabar"
        />
      </div>
      <div className="team-field">
        <label htmlFor={`${id}-steps`}>Langkah Mitigasi Berurutan</label>
        <textarea
          id={`${id}-steps`}
          name="mitigation_steps"
          rows={3}
          required
          maxLength={2000}
          defaultValue={state.values?.mitigation_steps ?? item?.mitigation_steps ?? ""}
          placeholder="1. LO menghubungi perwakilan HMD untuk aktivasi pembicara backup.&#10;2. MC mengisi ice-breaking & Pre-Test Wooclap 10 menit.&#10;3. Lapor Korlap di HT Ch. 1."
        />
      </div>
      <FormNotice error={state.error} message={state.message} revision={state.attempt} />
      <button type="submit" className="primary" disabled={pending || refreshing}>
        {pending ? "Menyimpan..." : submitLabel}
      </button>
    </form>
  );
}

function DeleteFieldEntityButton({
  scope,
  id,
  kind,
}: {
  scope: EventScope;
  id: string;
  kind: "zone" | "wave" | "playbook";
}) {
  const fn =
    kind === "zone"
      ? saveFieldZone.bind(null, scope)
      : kind === "wave"
        ? saveMobilizationWave.bind(null, scope)
        : savePlaybook.bind(null, scope);
  const [state, action, pending] = useActionState(fn, {});
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const lastRefreshed = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!state.message || lastRefreshed.current === state.attempt) return;
    lastRefreshed.current = state.attempt;
    startTransition(() => router.refresh());
  }, [state.message, state.attempt, router]);

  return (
    <form action={action} className="inline-form">
      <input type="hidden" name="action" value="DELETE" />
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="plain-button team-danger" disabled={pending || refreshing}>
        {pending ? "Menghapus..." : "Hapus"}
      </button>
      {state.error && <FormNotice error={state.error} revision={state.attempt} />}
    </form>
  );
}

export function FieldZonesAndMobilizationSection({
  scope,
  zones,
  waves,
  members,
  admin,
}: {
  scope: EventScope;
  zones: FieldZoneItem[];
  waves: MobilizationWaveItem[];
  members: Array<{ id: string; label: string }>;
  admin: boolean;
}) {
  const activePlan = useMemo<PlanVariant>(() => {
    const active = zones.find((z) => z.is_active_plan);
    return active?.plan_variant ?? "PLAN_A";
  }, [zones]);

  const [selectedPlan, setSelectedPlan] = useState<PlanVariant | "ALL">(activePlan);
  const [corridorFilter, setCorridorFilter] = useState<string>("ALL");

  const visibleZones = useMemo(() => {
    if (selectedPlan === "ALL") return zones;
    return zones.filter((z) => z.plan_variant === selectedPlan);
  }, [zones, selectedPlan]);

  const visibleWaves = useMemo(() => {
    if (corridorFilter === "ALL") return waves;
    return waves.filter((w) => w.corridor_side === corridorFilter);
  }, [waves, corridorFilter]);

  const totalKerkilUnits = useMemo(
    () => waves.reduce((sum, w) => sum + (w.vehicle_units || 0), 0),
    [waves],
  );
  const arrivedWaves = useMemo(
    () => waves.filter((w) => w.status === "TIBA_DI_TUJUAN").length,
    [waves],
  );

  return (
    <div className="field-ops-stack">
      {/* 1. Plotting Wilayah Geografis & Switch Plan A / Plan B */}
      <section className="event-panel" aria-labelledby="zones-heading">
        <div className="event-panel-head">
          <div>
            <h2 id="zones-heading">Plotting Wilayah Geografis &amp; Switch Plan A / Plan B</h2>
            <p className="team-muted">
              Plan aktif saat ini: <strong>{planVariantLabels[activePlan]}</strong> · Otomatis tersinkron ke Mode Baca Offline.
            </p>
          </div>
          {admin && selectedPlan !== "ALL" && selectedPlan !== activePlan && (
            <ActivatePlanButton scope={scope} plan={selectedPlan} />
          )}
        </div>

        <div className="jukjuk-filter-bar" role="group" aria-label="Pilih varian plan wilayah">
          <button
            type="button"
            className="jukjuk-chip"
            aria-pressed={selectedPlan === "ALL"}
            onClick={() => setSelectedPlan("ALL")}
          >
            Semua Plan ({zones.length})
          </button>
          {planVariants.map((variant) => {
            const count = zones.filter((z) => z.plan_variant === variant).length;
            return (
              <button
                key={variant}
                type="button"
                className="jukjuk-chip"
                aria-pressed={selectedPlan === variant}
                onClick={() => setSelectedPlan(variant)}
              >
                {planVariantLabels[variant]}
                {variant === activePlan ? " · AKTIF" : ""} ({count})
              </button>
            );
          })}
        </div>

        {admin && (
          <details className="event-disclosure">
            <summary className="secondary">+ Tambah Wilayah / Varian Plan</summary>
            <FieldZoneForm scope={scope} members={members} submitLabel="Simpan Zona Wilayah" />
          </details>
        )}

        {visibleZones.length === 0 ? (
          <p className="team-muted">
            Belum ada plotting wilayah geografis pada varian plan ini. Tambahkan pembagian WILAYAH-1 s.d. WILAYAH-10 untuk Plan A dan Plan B.
          </p>
        ) : (
          <ul className="field-zone-grid">
            {visibleZones.map((zone) => (
              <li
                key={zone.id}
                className="field-zone-card"
                data-active={zone.is_active_plan ? "true" : "false"}
              >
                <div className="field-zone-head">
                  <div className="field-zone-title">
                    <code className="field-zone-code">{zone.zone_code}</code>
                    <strong>{zone.zone_name}</strong>
                  </div>
                  <div className="field-zone-badges">
                    <span className="field-plan-pill" data-plan={zone.plan_variant}>
                      {planVariantLabels[zone.plan_variant]}
                    </span>
                    {zone.is_active_plan && (
                      <span className="qc-status-pill">Aktif di Lapangan</span>
                    )}
                  </div>
                </div>

                {zone.departments.length > 0 && (
                  <div className="field-dept-chips" aria-label="Departemen tercakup">
                    {zone.departments.map((dept) => (
                      <span key={dept} className="field-dept-chip">{dept}</span>
                    ))}
                  </div>
                )}

                {zone.pic_label && (
                  <p className="team-muted">PIC Wilayah: <strong>{zone.pic_label}</strong></p>
                )}
                {zone.contingency_notes && (
                  <p className="field-contingency-note">Kontingensi: {zone.contingency_notes}</p>
                )}

                {admin && (
                  <div className="field-card-actions">
                    <details className="event-disclosure">
                      <summary className="plain-button">Ubah Zona</summary>
                      <FieldZoneForm scope={scope} members={members} item={zone} submitLabel="Simpan Perubahan" />
                    </details>
                    <DeleteFieldEntityButton scope={scope} id={zone.id} kind="zone" />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 2. Mobilization Wave Tracker — Alur "Jalur Gaza" & Armada Kerkil */}
      <section className="event-panel" aria-labelledby="waves-heading">
        <div className="event-panel-head">
          <div>
            <h2 id="waves-heading">Mobilization Wave Tracker — &ldquo;Jalur Gaza&rdquo; &amp; Armada Kerkil</h2>
            <p className="team-muted">
              {arrivedWaves}/{waves.length} gelombang tiba · Total armada terjadwal: {totalKerkilUnits} unit Kerkil/Bus. Kru lapangan dapat memperbarui status keberangkatan langsung dari HP.
            </p>
          </div>
        </div>

        <div className="jukjuk-filter-bar" role="group" aria-label="Filter sisi koridor mobilisasi">
          <button
            type="button"
            className="jukjuk-chip"
            aria-pressed={corridorFilter === "ALL"}
            onClick={() => setCorridorFilter("ALL")}
          >
            Semua Koridor ({waves.length})
          </button>
          {corridorSides.map((side) => (
            <button
              key={side}
              type="button"
              className="jukjuk-chip"
              aria-pressed={corridorFilter === side}
              onClick={() => setCorridorFilter(side)}
            >
              {corridorSideLabels[side]} ({waves.filter((w) => w.corridor_side === side).length})
            </button>
          ))}
        </div>

        {admin && (
          <details className="event-disclosure">
            <summary className="secondary">+ Tambah Gelombang Mobilisasi</summary>
            <MobilizationWaveForm scope={scope} submitLabel="Simpan Gelombang" />
          </details>
        )}

        {visibleWaves.length === 0 ? (
          <p className="team-muted">
            Belum ada gelombang mobilisasi pada koridor ini. Catat urutan gelombang, koridor kanan/kiri, rute asal → Graha ITS, serta armada Kerkil/Bus.
          </p>
        ) : (
          <ul className="field-wave-list">
            {visibleWaves.map((wave) => (
              <li key={wave.id} className="field-wave-card" data-status={wave.status}>
                <div className="field-zone-head">
                  <div className="field-zone-title">
                    <code className="field-zone-code">W{wave.wave_order}</code>
                    <span className="field-corridor-pill">{corridorSideLabels[wave.corridor_side]}</span>
                    <strong>{wave.faculty_code}</strong>
                    <span className="team-muted">({wave.department_count} dept)</span>
                  </div>
                  <span className="wave-status-pill" data-status={wave.status}>
                    {mobilizationStatusLabels[wave.status]}
                  </span>
                </div>

                <p className="field-wave-route">
                  <span>{wave.origin_point}</span>
                  <span aria-hidden="true"> → </span>
                  <strong>{wave.destination_point}</strong>
                </p>

                <div className="field-wave-meta">
                  <span>Moda: <strong>{mobilizationTransportLabels[wave.transport_mode]}</strong></span>
                  {wave.vehicle_units > 0 && <span>Armada: <strong>{wave.vehicle_units} unit</strong></span>}
                  {(wave.scheduled_start || wave.scheduled_end) && (
                    <span>
                      Jadwal: <strong>{wave.scheduled_start ?? "—"} – {wave.scheduled_end ?? "—"}</strong>
                    </span>
                  )}
                </div>

                {wave.field_notes && <p className="team-muted">{wave.field_notes}</p>}

                <div className="field-card-actions">
                  <WaveQuickStatusForm scope={scope} wave={wave} targetStatus="DALAM_PERJALANAN" label="Berangkat" />
                  <WaveQuickStatusForm scope={scope} wave={wave} targetStatus="TIBA_DI_TUJUAN" label="Tiba ✓" />
                  <WaveQuickStatusForm scope={scope} wave={wave} targetStatus="TERHAMBAT" label="Terhambat!" />
                  {admin && (
                    <>
                      <details className="event-disclosure">
                        <summary className="plain-button">Ubah</summary>
                        <MobilizationWaveForm scope={scope} item={wave} submitLabel="Simpan Perubahan" />
                      </details>
                      <DeleteFieldEntityButton scope={scope} id={wave.id} kind="wave" />
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function ContingencyPlaybookSection({
  scope,
  playbooks,
  admin,
}: {
  scope: EventScope;
  playbooks: ContingencyPlaybookItem[];
  admin: boolean;
}) {
  const [categoryFilter, setCategoryFilter] = useState<PlaybookCategory | "ALL">("ALL");
  const [severityFilter, setSeverityFilter] = useState<PlaybookSeverity | "ALL">("ALL");

  const visible = useMemo(() => {
    return playbooks.filter((item) => {
      if (categoryFilter !== "ALL" && item.category !== categoryFilter) return false;
      if (severityFilter !== "ALL" && item.severity !== severityFilter) return false;
      return true;
    });
  }, [playbooks, categoryFilter, severityFilter]);

  return (
    <section className="event-panel" aria-labelledby="playbook-heading">
      <div className="event-panel-head">
        <div>
          <h2 id="playbook-heading">Offline Contingency Playbook (Katalog Worst-Case Lapangan)</h2>
          <p className="team-muted">
            Panduan mitigasi cepat saat kondisi darurat Hari-H. Seluruh skenario di bawah ini otomatis tersimpan ke Mode Baca Offline (<code>/offline.html</code>) ketika halaman dibuka.
          </p>
        </div>
        <span className="qc-status-pill">Siap Baca Offline ✓</span>
      </div>

      <div className="jukjuk-filter-bar" role="group" aria-label="Filter kategori playbook darurat">
        <button
          type="button"
          className="jukjuk-chip"
          aria-pressed={categoryFilter === "ALL"}
          onClick={() => setCategoryFilter("ALL")}
        >
          Semua Kategori ({playbooks.length})
        </button>
        {playbookCategories.map((cat) => (
          <button
            key={cat}
            type="button"
            className="jukjuk-chip"
            aria-pressed={categoryFilter === cat}
            onClick={() => setCategoryFilter(cat)}
          >
            {playbookCategoryLabels[cat]} ({playbooks.filter((p) => p.category === cat).length})
          </button>
        ))}
      </div>

      <div className="jukjuk-filter-bar" role="group" aria-label="Filter tingkat keparahan">
        <button
          type="button"
          className="jukjuk-chip"
          aria-pressed={severityFilter === "ALL"}
          onClick={() => setSeverityFilter("ALL")}
        >
          Semua Tingkat
        </button>
        {playbookSeverities.map((sev) => (
          <button
            key={sev}
            type="button"
            className="jukjuk-chip"
            aria-pressed={severityFilter === sev}
            onClick={() => setSeverityFilter(sev)}
          >
            {playbookSeverityLabels[sev]}
          </button>
        ))}
      </div>

      {admin && (
        <details className="event-disclosure">
          <summary className="secondary">+ Tambah Skenario Darurat</summary>
          <PlaybookForm scope={scope} submitLabel="Simpan Playbook" />
        </details>
      )}

      {visible.length === 0 ? (
        <p className="team-muted">
          Belum ada katalog skenario darurat yang cocok. Catat protokol worst-case (dosen ODL terlambat, mobilisasi molor, hujan deras, atau medis) agar panitia lapangan bisa bertindak tanpa panik.
        </p>
      ) : (
        <ul className="playbook-list">
          {visible.map((item) => (
            <li key={item.id} className="playbook-card" data-severity={item.severity}>
              <div className="field-zone-head">
                <div className="field-zone-badges">
                  <span className="playbook-sev-pill" data-severity={item.severity}>
                    {playbookSeverityLabels[item.severity]}
                  </span>
                  <span className="field-corridor-pill">{playbookCategoryLabels[item.category]}</span>
                  <span className="field-dept-chip">PIC: {item.owner_division}</span>
                </div>
                {item.escalation_contact_role && (
                  <span className="team-muted">Eskalasi: <strong>{item.escalation_contact_role}</strong></span>
                )}
              </div>

              <h3 className="playbook-trigger">{item.trigger_scenario}</h3>
              <p className="playbook-steps">{item.mitigation_steps}</p>

              {admin && (
                <div className="field-card-actions">
                  <details className="event-disclosure">
                    <summary className="plain-button">Ubah Playbook</summary>
                    <PlaybookForm scope={scope} item={item} submitLabel="Simpan Perubahan" />
                  </details>
                  <DeleteFieldEntityButton scope={scope} id={item.id} kind="playbook" />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
