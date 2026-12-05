import Link from "next/link";
import { can, positionLabels } from "@/modules/access/policy";
import { requireItsSession } from "@/modules/access/server";
import { logout } from "./actions";
import { NameForm } from "./workspace-forms";

export default async function WorkspacePage() {
  const { supabase, user } = await requireItsSession();
  const { data, error } = await supabase
    .from("workspace_members")
    .select("workspace_id, role, position, workspace_kind, workspaces!inner(name)")
    .eq("user_id", user.id);

  const workspaces = data?.filter(({ workspace_id: workspaceId, role, position, workspace_kind: kind }) =>
    can({ workspaceId, role, position, kind }, workspaceId, "workspace.read"),
  ).sort((a, b) => a.workspaces.name.localeCompare(b.workspaces.name, "id"));
  const hasPersonal = workspaces?.some((item) => item.workspace_kind === "PERSONAL");

  return (
    <main className="workspace">
      <header>
        <div>
          <p className="workspace-brand">INI LHO ITS! 2028</p>
          <h1>Workspace panitia</h1>
        </div>
        <form action={logout}><button className="secondary">Keluar</button></form>
      </header>
      {error ? (
        <p role="alert" className="error">Daftar workspace belum dapat dimuat. Muat ulang halaman.</p>
      ) : workspaces?.length ? (
        <ul>
          {workspaces.map((item) => (
            <li key={item.workspace_id} className="workspace-list-item">
              <Link className="workspace-link" href={item.workspace_kind === "PERSONAL"
                ? `/workspace/${item.workspace_id}/finance` : `/workspace/${item.workspace_id}`}>{item.workspaces.name}</Link>
              <div className="workspace-row-links">
                <span>{positionLabels[item.position]}</span>
                {item.workspace_kind === "ORGANISASI" && <Link href={`/workspace/${item.workspace_id}${item.role === "ADMIN" ? "#anggota" : "#sub-event"}`}>
                  {item.role === "ADMIN" ? "Kelola workspace" : "Sub-event"}
                </Link>}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">
          <strong>Belum ada workspace yang ditugaskan</strong>
          Hubungi pengelola panitia untuk mendapatkan akses.
        </p>
      )}
      {!error && !hasPersonal && <section className="personal-workspace" aria-labelledby="personal-workspace-heading">
        <h2 id="personal-workspace-heading">Workspace personal</h2>
        <p className="team-muted">Catat kas pribadi di workspace yang hanya bisa kamu akses.</p>
        <NameForm />
      </section>}
    </main>
  );
}
