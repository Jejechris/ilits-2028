import Link from "next/link";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { can, isItsEmail, positionLabels, type Membership } from "@/modules/access/policy";
import { logout } from "./actions";

export default async function WorkspacePage() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect("/login");

  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email_confirmed_at || !isItsEmail(user.email ?? "")) redirect("/login");

  const { data, error } = await supabase
    .from("workspace_members")
    .select("workspace_id, role, position, workspaces!inner(name)")
    .eq("user_id", user.id)
    .returns<Array<{
      workspace_id: string;
      role: Membership["role"];
      position: Membership["position"];
      workspaces: { name: string };
    }>>();

  const workspaces = data?.filter(({ workspace_id: workspaceId, role, position }) =>
    can({ workspaceId, role, position }, workspaceId, "workspace.read"),
  ).sort((a, b) => a.workspaces.name.localeCompare(b.workspaces.name, "id"));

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
            <li key={item.workspace_id}>
              <Link className="workspace-link" href={`/workspace/${item.workspace_id}/finance`}>{item.workspaces.name}</Link>
              <span>{positionLabels[item.position]}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">
          <strong>Belum ada workspace yang ditugaskan</strong>
          Hubungi pengelola panitia untuk mendapatkan akses.
        </p>
      )}
    </main>
  );
}
