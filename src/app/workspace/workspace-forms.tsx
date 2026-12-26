"use client";

import { useActionState, useEffect, useId, useState } from "react";
import { FormNotice } from "@/components/form-notice";
import { organizationPositions } from "@/modules/access/organization-positions";
import { positionLabels, type OrganizationPosition } from "@/modules/access/policy";
import { changeMember, createPersonal, createSubEvent, type MemberFields, type WorkspaceFormState } from "./membership-actions";

type SubEvent = { id: string; name: string };

function Feedback({ state }: { state: WorkspaceFormState }) {
  return <FormNotice error={state.error} message={state.message} revision={state.revision} />;
}

export function NameForm({ workspace }: { workspace?: string }) {
  const [state, action, pending] = useActionState(workspace ? createSubEvent.bind(null, workspace) : createPersonal, {});
  const id = useId();
  const reloading = Boolean(workspace && state.message);

  useEffect(() => {
    if (reloading) window.location.reload();
  }, [reloading]);

  return (
    <form action={action} className="team-form">
      <div key={state.revision ?? 0} className="team-field">
        <label htmlFor={id}>{workspace ? "Nama sub-event" : "Nama workspace personal"}</label>
        <input id={id} name="name" minLength={1} maxLength={120} defaultValue={state.value ?? ""} required />
      </div>
      <Feedback state={state} />
      <button className="primary" disabled={pending || reloading}>{pending ? "Menyimpan…" : workspace ? "Tambah sub-event" : "Buat workspace personal"}</button>
    </form>
  );
}

function MemberInputs({ events, existing, values }: { events: SubEvent[]; existing: boolean; values: MemberFields }) {
  const [position, setPosition] = useState(values.position);
  const id = useId();

  return (
      <div className="team-fields">
        {!existing && <div className="team-field">
          <label htmlFor={id + "email"}>Email ITS anggota</label>
          <input id={id + "email"} name="email" type="email" placeholder="nama@student.its.ac.id" maxLength={254}
            defaultValue={values.email} required />
        </div>}
        <div className="team-field">
          <label htmlFor={id + "position"}>Jabatan</label>
          <select id={id + "position"} name="position" required value={position}
            onChange={(event) => setPosition(event.target.value as OrganizationPosition | "")}>
            <option value="">Pilih jabatan</option>
            {organizationPositions.map((value) => <option key={value} value={value}>{positionLabels[value]}</option>)}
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

export function MemberForm({ workspace, events, member }: {
  workspace: string;
  events: SubEvent[];
  member?: { id: string; position: OrganizationPosition; sub_event_id: string | null };
}) {
  const [state, action, pending] = useActionState(changeMember.bind(null, workspace, member?.id ?? null, false), {});
  const values = state.values ?? { email: "", position: member?.position ?? "", subEvent: member?.sub_event_id ?? "" };
  const reloading = Boolean(state.message);

  useEffect(() => {
    if (!reloading) return;
    if (!member) {
      if (new URLSearchParams(window.location.search).get("open") === "invite") {
        window.location.reload();
      } else {
        window.location.replace("?open=invite");
      }
      return;
    }
    window.location.reload();
  }, [reloading, member]);

  return (
    <form action={action} className="team-form">
      <MemberInputs key={state.revision ?? 0} events={events} existing={Boolean(member)} values={values} />
      <Feedback state={state} />
      <button className="primary" disabled={pending || reloading}>{pending ? "Menyimpan…" : member ? "Simpan keanggotaan" : "Tambah anggota"}</button>
    </form>
  );
}

export function RemoveMemberForm({ workspace, member }: { workspace: string; member: string }) {
  const [state, action, pending] = useActionState(changeMember.bind(null, workspace, member, true), {});
  const reloading = Boolean(state.message);

  useEffect(() => {
    if (reloading) window.location.reload();
  }, [reloading]);

  return (
    <form action={action} className="team-form">
      <p className="team-muted">Anggota akan kehilangan akses ke workspace dan sub-event terkait.</p>
      <Feedback state={state} />
      <button className="secondary team-danger" disabled={pending || reloading}>{pending ? "Mencabut…" : "Cabut akses anggota"}</button>
    </form>
  );
}
