"use client";

import { useActionState, useEffect, useId, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FormNotice } from "@/components/form-notice";
import { vipStatuses, vipStatusLabels, type EventScope, type VipTracker } from "@/modules/events/types";
import { saveVip } from "./actions";

function useVipSoftRefresh(attempt?: number, message?: string) {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const lastRefreshed = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!message || attempt === undefined || lastRefreshed.current === attempt) return;
    lastRefreshed.current = attempt;
    window.dispatchEvent(new CustomEvent("ilits:event-form-saved"));
    startTransition(() => {
      if (new URLSearchParams(window.location.search).has("open")) {
        router.replace("?view=tugas#event-vip");
      } else {
        router.refresh();
      }
    });
  }, [attempt, message, router]);

  return refreshing;
}

export function VipCreateForm({ scope }: { scope: EventScope }) {
  const [state, submit, pending] = useActionState(saveVip.bind(null, scope), {});
  const base = useId();
  const refreshing = useVipSoftRefresh(state.attempt, state.message);

  return (
    <form action={submit} className="team-form event-form">
      <div className="team-fields" key={state.attempt ?? 0}>
        <div className="team-field">
          <label htmlFor={`${base}name`}>Nama tamu / pembicara</label>
          <input
            id={`${base}name`}
            name="name"
            required
            maxLength={120}
            defaultValue={state.values?.name ?? ""}
            placeholder="Contoh: Prof. Dr. Bambang Pramujati"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${base}role`}>Jabatan / peran</label>
          <input
            id={`${base}role`}
            name="role"
            required
            maxLength={120}
            defaultValue={state.values?.role ?? ""}
            placeholder="Contoh: Rektor ITS / Keynote Speaker"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${base}lo`}>LO pendamping (opsional)</label>
          <input
            id={`${base}lo`}
            name="lo_name"
            maxLength={120}
            defaultValue={state.values?.lo_name ?? ""}
            placeholder="Contoh: Dimas (LO Protokol)"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${base}location`}>Lokasi awal (opsional)</label>
          <input
            id={`${base}location`}
            name="location"
            maxLength={160}
            defaultValue={state.values?.location ?? ""}
            placeholder="Contoh: Gerbang Utama / Holding Room A"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${base}status`}>Status awal</label>
          <select id={`${base}status`} name="status" defaultValue={state.values?.status ?? "NOT_ARRIVED"}>
            {vipStatuses.map((status) => (
              <option key={status} value={status}>{vipStatusLabels[status]}</option>
            ))}
          </select>
        </div>
      </div>
      <FormNotice error={state.error} message={state.message} revision={state.attempt} />
      <button className="primary" disabled={pending || refreshing}>
        {pending ? "Menyimpan…" : "Tambah tamu VIP"}
      </button>
    </form>
  );
}

export function VipUpdateForm({ scope, vip }: { scope: EventScope; vip: VipTracker }) {
  const [state, submit, pending] = useActionState(saveVip.bind(null, scope), {});
  const base = useId();
  const refreshing = useVipSoftRefresh(state.attempt, state.message);

  return (
    <form action={submit} className="vip-inline-form">
      <input type="hidden" name="id" value={vip.id} />
      <div className="vip-inline-fields" key={state.attempt ?? 0}>
        <div className="team-field">
          <label htmlFor={`${base}status`}>Status terkini</label>
          <select id={`${base}status`} name="status" defaultValue={state.values?.status ?? vip.status}>
            {vipStatuses.map((status) => (
              <option key={status} value={status}>{vipStatusLabels[status]}</option>
            ))}
          </select>
        </div>
        <div className="team-field">
          <label htmlFor={`${base}location`}>Lokasi terkini</label>
          <input
            id={`${base}location`}
            name="location"
            maxLength={160}
            defaultValue={state.values?.location ?? vip.location ?? ""}
            placeholder="Contoh: Holding Room VIP Lt. 2"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${base}lo`}>LO pendamping</label>
          <input
            id={`${base}lo`}
            name="lo_name"
            maxLength={120}
            defaultValue={state.values?.lo_name ?? vip.lo_name ?? ""}
            placeholder="Nama LO"
          />
        </div>
      </div>
      <FormNotice error={state.error} message={state.message} revision={state.attempt} />
      <button className="secondary" disabled={pending || refreshing}>
        {pending ? "Menyimpan…" : "Perbarui posisi"}
      </button>
    </form>
  );
}

export function VipDeleteForm({ scope, vipId }: { scope: EventScope; vipId: string }) {
  const [state, submit, pending] = useActionState(saveVip.bind(null, scope), {});
  const refreshing = useVipSoftRefresh(state.attempt, state.message);

  return (
    <form action={submit} className="vip-delete-form">
      <input type="hidden" name="action" value="DELETE" />
      <input type="hidden" name="id" value={vipId} />
      <FormNotice error={state.error} message={state.message} revision={state.attempt} />
      <button className="secondary team-danger" disabled={pending || refreshing}>
        {pending ? "Menghapus…" : "Hapus tamu"}
      </button>
    </form>
  );
}
