"use client";

import { useActionState, useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FormNotice } from "@/components/form-notice";
import { organizationPositions } from "@/modules/access/organization-positions";
import { positionLabels, type OrganizationPosition } from "@/modules/access/policy";
import {
  changeMember,
  createPersonal,
  createSubEvent,
  createUnitWorkspace,
  type MemberFields,
  type WorkspaceFormState,
} from "./membership-actions";

type SubEvent = { id: string; name: string };

function Feedback({ state }: { state: WorkspaceFormState }) {
  return <FormNotice error={state.error} message={state.message} revision={state.revision} />;
}

/**
 * Menyegarkan Server Component secara halus (soft refresh) setelah mutasi berhasil
 * tanpa full-page reload dan tetap mempertahankan panel <details> yang terbuka.
 */
function useSoftRefreshOnSuccess(revision?: number, message?: string) {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const lastRefreshed = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!message || revision === undefined || lastRefreshed.current === revision) return;
    lastRefreshed.current = revision;
    startTransition(() => {
      router.refresh();
    });
  }, [message, revision, router]);

  return refreshing;
}

export function NameForm({ workspace }: { workspace?: string }) {
  const [state, action, pending] = useActionState(workspace ? createSubEvent.bind(null, workspace) : createPersonal, {});
  const id = useId();
  const refreshing = useSoftRefreshOnSuccess(state.revision, workspace ? state.message : undefined);

  return (
    <form action={action} className="team-form">
      <div key={state.revision ?? 0} className="team-field">
        <label htmlFor={id}>{workspace ? "Nama sub-event" : "Nama workspace personal"}</label>
        <input id={id} name="name" minLength={1} maxLength={120} defaultValue={state.value ?? ""} required />
      </div>
      <Feedback state={state} />
      <button className="primary" disabled={pending || refreshing}>{pending ? "Menyimpan…" : workspace ? "Tambah sub-event" : "Buat workspace personal"}</button>
    </form>
  );
}

export function UnitWorkspaceForm({
  parentWorkspace,
  unitType,
}: {
  parentWorkspace: string;
  unitType: "DIVISION" | "SUB_DIVISION";
}) {
  const [state, action, pending] = useActionState(
    createUnitWorkspace.bind(null, parentWorkspace, unitType),
    {},
  );
  const id = useId();
  const refreshing = useSoftRefreshOnSuccess(state.revision, state.message);
  const isDivision = unitType === "DIVISION";

  return (
    <form action={action} className="team-form">
      <div key={state.revision ?? 0} className="team-field">
        <label htmlFor={id}>{isDivision ? "Nama Divisi" : "Nama Sub-Divisi"}</label>
        <input
          id={id}
          name="name"
          minLength={1}
          maxLength={120}
          placeholder={isDivision ? "Contoh: Divisi Acara" : "Contoh: Sub-Divisi Open Campus"}
          defaultValue={state.value ?? ""}
          required
        />
      </div>
      <Feedback state={state} />
      <button className="primary" disabled={pending || refreshing}>
        {pending ? "Membuat…" : isDivision ? "Buat workspace Divisi" : "Buat workspace Sub-Divisi"}
      </button>
    </form>
  );
}

function MemberInputs({ events, existing, values, allowedPositions }: {
  events: SubEvent[];
  existing: boolean;
  values: MemberFields;
  allowedPositions: OrganizationPosition[];
}) {
  const [position, setPosition] = useState(values.position);
  const id = useId();

  return (
      <div className="team-fields">
        {!existing && <div className="team-field">
          <label htmlFor={id + "email"}>Email ITS anggota</label>
          <input
            id={id + "email"}
            name="email"
            type="text"
            inputMode="email"
            autoComplete="off"
            placeholder="5025261204 atau nama@student.its.ac.id"
            maxLength={254}
            defaultValue={values.email}
            required
          />
        </div>}
        <div className="team-field">
          <label htmlFor={id + "position"}>Jabatan</label>
          <select id={id + "position"} name="position" required value={position}
            onChange={(event) => setPosition(event.target.value as OrganizationPosition | "")}>
            <option value="">Pilih jabatan</option>
            {allowedPositions.map((value) => <option key={value} value={value}>{positionLabels[value]}</option>)}
          </select>
        </div>
        {position === "STAFF" && <div className="team-field">
          <label htmlFor={id + "event"}>Sub-event penugasan</label>
          <select id={id + "event"} name="sub_event" required defaultValue={values.subEvent}>
            <option value="">Pilih sub-event</option>
            {events.map((event) => <option key={event.id} value={event.id}>{event.name}</option>)}
          </select>
          {!events.length && <p className="team-muted">Tambahkan sub-event sebelum menugaskan Staff.</p>}
        </div>}
      </div>
  );
}

export function MemberForm({ workspace, events, member, allowedPositions = organizationPositions }: {
  workspace: string;
  events: SubEvent[];
  member?: { id: string; position: OrganizationPosition; sub_event_id: string | null };
  allowedPositions?: OrganizationPosition[];
}) {
  const [state, action, pending] = useActionState(changeMember.bind(null, workspace, member?.id ?? null, false), {});
  const values = state.values ?? { email: "", position: member?.position ?? "", subEvent: member?.sub_event_id ?? "" };
  const refreshing = useSoftRefreshOnSuccess(state.revision, state.message);

  return (
    <form action={action} className="team-form">
      <MemberInputs
        key={state.revision ?? 0}
        events={events}
        existing={Boolean(member)}
        values={values}
        allowedPositions={allowedPositions}
      />
      <Feedback state={state} />
      <button className="primary" disabled={pending || refreshing}>{pending ? "Menyimpan…" : member ? "Simpan keanggotaan" : "Tambah anggota"}</button>
    </form>
  );
}

export function RemoveMemberForm({ workspace, member }: { workspace: string; member: string }) {
  const [state, action, pending] = useActionState(changeMember.bind(null, workspace, member, true), {});
  const refreshing = useSoftRefreshOnSuccess(state.revision, state.message);

  return (
    <form action={action} className="team-form">
      <p className="team-muted">Anggota akan kehilangan akses ke workspace dan sub-event terkait.</p>
      <Feedback state={state} />
      <button className="secondary team-danger" disabled={pending || refreshing}>{pending ? "Mencabut…" : "Cabut akses anggota"}</button>
    </form>
  );
}
