"use client";

import { useActionState, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FormNotice } from "@/components/form-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { listEventFieldSnapshots } from "@/modules/events/offline-cache";
import {
  playbookCategories,
  playbookCategoryLabels,
  playbookSeverities,
  playbookSeverityLabels,
  type ContingencyPlaybookItem,
  type EventScope,
  type PlaybookCategory,
  type PlaybookSeverity,
} from "@/modules/events/types";
import { savePlaybook } from "./actions";

function PlaybookDrawerForm({
  scope,
  item,
  submitLabel,
  onSaved,
}: {
  scope: EventScope;
  item?: ContingencyPlaybookItem;
  submitLabel: string;
  onSaved?: () => void;
}) {
  const [state, action, pending] = useActionState(savePlaybook.bind(null, scope), {});
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const lastRefreshed = useRef<number | undefined>(undefined);
  const id = useId();

  useEffect(() => {
    if (!state.message || lastRefreshed.current === state.attempt) return;
    lastRefreshed.current = state.attempt;
    onSaved?.();
    startTransition(() => router.refresh());
  }, [state.message, state.attempt, router, onSaved]);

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
            placeholder="Mis. Korlap Central Event (HT Ch. 1)"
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
          placeholder="1. LO menghubungi perwakilan HMD untuk pembicara backup.&#10;2. MC isi ice-breaking 10 menit."
        />
      </div>
      <FormNotice error={state.error} message={state.message} revision={state.attempt} />
      <button type="submit" className="primary" disabled={pending || refreshing}>
        {pending ? "Menyimpan..." : submitLabel}
      </button>
    </form>
  );
}

function DeletePlaybookButton({ scope, id }: { scope: EventScope; id: string }) {
  const [state, action, pending] = useActionState(savePlaybook.bind(null, scope), {});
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

/**
 * Tombol kontras tinggi "Playbook Darurat" di header Event Hub Hari-H yang membuka
 * SlideOverDrawer katalog worst-case (100% bisa dicari/difilter saat offline).
 */
export function PlaybookDrawerTrigger({
  scope,
  playbooks,
  admin,
  defaultOpen = false,
}: {
  scope: EventScope;
  playbooks: ContingencyPlaybookItem[];
  admin: boolean;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [offlineFallback, setOfflineFallback] = useState<ContingencyPlaybookItem[] | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<PlaybookCategory | "ALL">("ALL");
  const [severityFilter, setSeverityFilter] = useState<PlaybookSeverity | "ALL">("ALL");
  const [showAddForm, setShowAddForm] = useState(false);

  // Fallback otomatis ke arsip offline localStorage jika data kosong / sinyal terputus
  useEffect(() => {
    if (playbooks.length > 0) return;
    try {
      const snap = listEventFieldSnapshots(window.localStorage).find((s) => s.eventId === scope.event);
      if (snap?.contingency_playbooks && snap.contingency_playbooks.length > 0) {
        setOfflineFallback(
          snap.contingency_playbooks.map((pb, idx) => ({
            id: `offline-${idx}`,
            category: pb.category,
            trigger_scenario: pb.trigger_scenario,
            severity: pb.severity,
            owner_division: pb.owner_division,
            mitigation_steps: pb.mitigation_steps,
            escalation_contact_role: pb.escalation_contact_role,
            updated_by: null,
            updated_at: snap.savedAt,
          })),
        );
      }
    } catch {
      // Abaikan jika storage tidak tersedia
    }
  }, [playbooks.length, scope.event]);

  const effectivePlaybooks = useMemo(
    () => (playbooks.length > 0 ? playbooks : (offlineFallback ?? [])),
    [playbooks, offlineFallback],
  );

  const visible = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return effectivePlaybooks.filter((item) => {
      if (categoryFilter !== "ALL" && item.category !== categoryFilter) return false;
      if (severityFilter !== "ALL" && item.severity !== severityFilter) return false;
      if (!q) return true;
      return (
        item.trigger_scenario.toLowerCase().includes(q) ||
        item.mitigation_steps.toLowerCase().includes(q) ||
        item.owner_division.toLowerCase().includes(q) ||
        (item.escalation_contact_role ?? "").toLowerCase().includes(q)
      );
    });
  }, [effectivePlaybooks, categoryFilter, severityFilter, searchQuery]);

  return (
    <>
      <button
        type="button"
        className="event-emergency-btn"
        onClick={() => setOpen(true)}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
          <path d="M12 9v4" />
          <path d="M12 17h.01" />
        </svg>
        <span>Playbook Darurat</span>
        <span className="event-emergency-count">{effectivePlaybooks.length}</span>
      </button>

      <SlideOverDrawer
        open={open}
        onClose={() => setOpen(false)}
        kicker="Katalog Worst-Case · Siap Offline"
        title="Playbook Darurat Lapangan"
        subtitle="Protokol mitigasi cepat Hari-H berdasarkan kategori risiko — tersimpan otomatis di perangkat untuk kondisi sinyal drop."
        size="lg"
      >
        <div className="playbook-drawer-stack">
          <div className="playbook-drawer-search">
            <label htmlFor="playbook-search-input" className="sr-only">Cari skenario darurat</label>
            <input
              id="playbook-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari skenario (mis. dosen terlambat, hujan, medis, lab)..."
            />
            {admin && (
              <button
                type="button"
                className="secondary"
                onClick={() => setShowAddForm((prev) => !prev)}
              >
                {showAddForm ? "Tutup Form" : "+ Tambah Skenario"}
              </button>
            )}
          </div>

          <div className="jukjuk-filter-bar" role="group" aria-label="Filter kategori playbook darurat">
            <button
              type="button"
              className="jukjuk-chip"
              aria-pressed={categoryFilter === "ALL"}
              onClick={() => setCategoryFilter("ALL")}
            >
              Semua ({effectivePlaybooks.length})
            </button>
            {playbookCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                className="jukjuk-chip"
                aria-pressed={categoryFilter === cat}
                onClick={() => setCategoryFilter(cat)}
              >
                {playbookCategoryLabels[cat]} ({effectivePlaybooks.filter((p) => p.category === cat).length})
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

          {admin && showAddForm && (
            <div className="playbook-add-box">
              <PlaybookDrawerForm
                scope={scope}
                submitLabel="Simpan Playbook"
                onSaved={() => setShowAddForm(false)}
              />
            </div>
          )}

          {visible.length === 0 ? (
            <p className="team-muted">
              Belum ada skenario darurat yang cocok dengan pencarian atau filter ini.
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
                        <PlaybookDrawerForm scope={scope} item={item} submitLabel="Simpan Perubahan" />
                      </details>
                      <DeletePlaybookButton scope={scope} id={item.id} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </SlideOverDrawer>
    </>
  );
}
