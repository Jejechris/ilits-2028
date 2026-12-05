import Link from "next/link";
import { redirect } from "next/navigation";
import { can, positionLabels } from "@/modules/access/policy";
import { requireWorkspace } from "@/modules/access/server";
import { MemberForm, NameForm, RemoveMemberForm } from "../workspace-forms";

export default async function OrganizationWorkspace({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { supabase, user, name, membership } = await requireWorkspace(workspaceId);
  if (membership.kind === "PERSONAL") redirect(`/workspace/${workspaceId}/finance`);

  const admin = can(membership, workspaceId, "workspace.manage");
  const [subEvents, roster] = await Promise.all([
    supabase.from("event_sub_events").select("id, name").eq("workspace_id", workspaceId).order("name"),
    admin ? supabase.rpc("workspace_roster", { p_workspace: workspaceId }) : null,
  ]);
  const events = subEvents.data ?? [];
  const eventNames = new Map(events.map((event) => [event.id, event.name]));

  return (
    <main className="team">
      <header className="team-header">
        <Link className="workspace-link" href="/workspace">Semua workspace</Link>
        <h1>{name}</h1>
        <p className="team-muted">{positionLabels[membership.position]}</p>
      </header>

      <nav className="team-navigation" aria-label="Workspace organisasi">
        <a href="#sub-event">Sub-event</a>
        <Link href={`/workspace/${workspaceId}/finance`}>Keuangan</Link>
        {admin && <a href="#anggota">Anggota</a>}
      </nav>

      <section id="sub-event" aria-labelledby="workspace-events" className="team-section">
        <h2 id="workspace-events">Sub-event</h2>
        {subEvents.error ? <p role="alert" className="error">Sub-event belum dapat dimuat.</p> :
          events.length ? (
            <ul className="team-list">
              {events.map((event) => (
                <li key={event.id}>
                  <Link className="workspace-link" href={`/workspace/${workspaceId}/events/${event.id}`}>{event.name}</Link>
                </li>
              ))}
            </ul>
          ) : <p className="team-muted">{membership.position === "STAFF" ? "Belum ada sub-event yang ditugaskan." : "Belum ada sub-event."}</p>}
        {admin && <details className="team-panel"><summary>Tambah sub-event</summary><NameForm workspace={workspaceId} /></details>}
      </section>

      {admin && (
        <section id="anggota" aria-labelledby="workspace-members" className="team-section">
          <h2 id="workspace-members">Anggota</h2>
          {roster?.error && <p role="alert" className="error">Daftar anggota belum dapat dimuat.</p>}
          <ul className="team-list">
            {roster?.data?.map((member) => (
              <li key={member.id} className="team-member">
                <div className="team-row">
                  <div>
                    <strong>{member.email ?? "Akun tanpa email"}</strong>
                    {member.id === user.id && <span className="team-self">Kamu</span>}
                    {!member.verified && <p className="error">Email ITS belum terverifikasi</p>}
                  </div>
                  <div className="team-assignment">
                    <span>{positionLabels[member.position]}</span>
                    {member.position === "STAFF" && <p>{member.sub_event_id ? eventNames.get(member.sub_event_id) : "Belum ditugaskan"}</p>}
                  </div>
                </div>
                <details>
                  <summary>Kelola akses</summary>
                  <MemberForm key={`${member.id}:${member.position}:${member.sub_event_id}`} workspace={workspaceId} events={events} member={member} />
                  <details className="team-revoke">
                    <summary>Cabut akses</summary>
                    <RemoveMemberForm workspace={workspaceId} member={member.id} />
                  </details>
                </details>
              </li>
            ))}
          </ul>
          <details className="team-panel">
            <summary>Tambah anggota</summary>
            <p className="team-muted">Anggota perlu masuk dengan email ITS sekali untuk memverifikasi akunnya.</p>
            <MemberForm workspace={workspaceId} events={events} />
          </details>
        </section>
      )}
    </main>
  );
}
