import { RouteLink } from "@/components/route-link";
import { can, positionLabels } from "@/modules/access/policy";
import { requireItsSession } from "@/modules/access/server";
import { getJakartaCountdown } from "@/modules/event/rundown-utils";
import { rupiah, sumDecimalStrings } from "@/modules/finance/types";
import { NameForm } from "./workspace-forms";

export default async function WorkspacePage() {
  const { supabase, user } = await requireItsSession();
  // Aktifkan otomatis undangan pre-approved roster yang tertunda (idempoten).
  await supabase.rpc("workspace_claim_invites");
  const { data, error } = await supabase
    .from("workspace_members")
    .select("workspace_id, role, position, workspace_kind, workspaces!inner(name)")
    .eq("user_id", user.id);

  const workspaces = data?.filter(({ workspace_id: workspaceId, role, position, workspace_kind: kind }) =>
    can({ workspaceId, role, position, kind }, workspaceId, "workspace.read"),
  ).sort((a, b) => a.workspaces.name.localeCompare(b.workspaces.name, "id"));
  const hasPersonal = workspaces?.some((item) => item.workspace_kind === "PERSONAL");
  const orgWorkspaces = workspaces?.filter((item) => item.workspace_kind === "ORGANISASI") ?? [];

  // Ringkasan eksekutif lintas workspace organisasi via 1 RPC agregasi (tanpa N+1 & tanpa Suspense).
  const [execResult, subEventsResult] = orgWorkspaces.length
    ? await Promise.all([
        supabase.rpc("workspace_executive_overview"),
        supabase
          .from("event_sub_events")
          .select("id, workspace_id, name, event_date")
          .in("workspace_id", orgWorkspaces.map((item) => item.workspace_id)),
      ])
    : [
        { data: [] },
        { data: [] as Array<{ id: string; workspace_id: string; name: string; event_date: string | null }> },
      ];

  const execRows = execResult.data ?? [];
  const execByWorkspace = new Map(execRows.map((item) => [item.workspace_id, item]));
  const totalBalance = sumDecimalStrings(execRows.map((item) => item.balance));
  const totalPendingFinance = execRows.reduce((sum, item) => sum + item.pending_finance_count, 0);
  const totalPendingProgress = execRows.reduce((sum, item) => sum + item.pending_progress_count, 0);
  const totalPending = totalPendingFinance + totalPendingProgress;

  const totalStations = execRows.reduce((sum, item) => sum + item.stations_total, 0);
  const readyStations = execRows.reduce((sum, item) => sum + item.stations_ready, 0);
  const totalTasks = execRows.reduce((sum, item) => sum + item.tasks_total, 0);
  const weightedTaskSum = execRows.reduce((sum, item) => sum + item.tasks_avg_progress * item.tasks_total, 0);
  const avgTaskProgress = totalTasks > 0 ? Math.round(weightedTaskSum / totalTasks) : 0;
  const stationReadiness = totalStations > 0 ? Math.round((readyStations / totalStations) * 100) : 0;
  const overallReadiness =
    totalStations > 0 && totalTasks > 0
      ? Math.round((stationReadiness + avgTaskProgress) / 2)
      : totalStations > 0
        ? stationReadiness
        : avgTaskProgress;

  const subEvents = subEventsResult.data ?? [];
  const subEventCountByWorkspace = new Map<string, number>();
  for (const item of subEvents) {
    subEventCountByWorkspace.set(item.workspace_id, (subEventCountByWorkspace.get(item.workspace_id) ?? 0) + 1);
  }
  const upcomingEvents = subEvents
    .filter((item): item is typeof item & { event_date: string } => Boolean(item.event_date))
    .map((item) => ({ ...item, countdown: getJakartaCountdown(item.event_date) }))
    .filter((item) => item.countdown.daysLeft >= 0)
    .sort((a, b) => a.countdown.daysLeft - b.countdown.daysLeft);
  const nearestEvent = upcomingEvents[0] ?? null;

  return (
    <main id="konten" className="workspace page-surface" tabIndex={-1}>
      <header className="page-heading">
        <h1>Workspace panitia</h1>
        <p className="description">Pilih workspace untuk membuka sub-event atau catatan kas.</p>
      </header>
      {!error && orgWorkspaces.length > 0 && (
        <section aria-label="Ringkasan eksekutif lintas workspace" className="overview-strip">
          <div className="overview-stat">
            <div className="stat-head-row">
              <span className="overview-stat-label">Total saldo organisasi</span>
              <span className="stat-icon-box" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" /><path d="M16 12h.01M3 10h18" /></svg>
              </span>
            </div>
            <strong className="overview-stat-value">{rupiah(totalBalance)}</strong>
            <span className="overview-stat-hint">Akumulasi {orgWorkspaces.length} organisasi terverifikasi</span>
          </div>
          <div className="overview-stat">
            <div className="stat-head-row">
              <span className="overview-stat-label">Kesiapan rangkaian</span>
              <span className="stat-icon-box" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><path d="m9 11 3 3L22 4" /></svg>
              </span>
            </div>
            <strong className="overview-stat-value">{overallReadiness}%</strong>
            <span className="overview-stat-hint">
              {totalStations > 0 || totalTasks > 0
                ? `${readyStations}/${totalStations} pos siap · tugas ${avgTaskProgress}%`
                : nearestEvent
                  ? `Terdekat: ${nearestEvent.name} (${nearestEvent.countdown.label})`
                  : `${subEvents.length} sub-event tercatat`}
            </span>
          </div>
          <div className="overview-stat">
            <div className="stat-head-row">
              <span className="overview-stat-label">Persetujuan tertunda</span>
              <span className="stat-icon-box" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
              </span>
            </div>
            <strong className="overview-stat-value">{totalPending}</strong>
            {totalPending > 0 ? (
              <span className="overview-stat-pill">
                {totalPendingFinance} kas · {totalPendingProgress} progres
              </span>
            ) : (
              <span className="overview-stat-hint">Semua antrean persetujuan bersih</span>
            )}
          </div>
          <div className="overview-stat">
            <div className="stat-head-row">
              <span className="overview-stat-label">Workspace &amp; agenda</span>
              <span className="stat-icon-box" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>
              </span>
            </div>
            <strong className="overview-stat-value">{workspaces?.length ?? 0}</strong>
            <span className="overview-stat-hint">
              {nearestEvent
                ? `${subEvents.length} sub-event · ${nearestEvent.countdown.label}`
                : `${orgWorkspaces.length} organisasi${hasPersonal ? " · 1 personal" : ""} · ${subEvents.length} sub-event`}
            </span>
          </div>
        </section>
      )}
      {error ? (
        <p role="alert" className="error">Daftar workspace belum dapat dimuat. Muat ulang halaman.</p>
      ) : workspaces?.length ? (
        <ul className="workspace-list">
          {workspaces.map((item) => {
            const exec = execByWorkspace.get(item.workspace_id);
            const eventCount = subEventCountByWorkspace.get(item.workspace_id) ?? 0;
            const pendingCount = (exec?.pending_finance_count ?? 0) + (exec?.pending_progress_count ?? 0);
            const stationNote = exec && exec.stations_total > 0 ? ` · ${exec.stations_ready}/${exec.stations_total} pos` : "";
            return (
              <li key={item.workspace_id} className="workspace-list-item">
                <div className="workspace-row-title">
                  <span className="workspace-type">
                    {item.workspace_kind === "PERSONAL"
                      ? "Personal"
                      : `Organisasi${exec?.balance ? ` · ${rupiah(exec.balance)}` : ""} · ${eventCount} sub-event${stationNote}`}
                  </span>
                  <RouteLink className="workspace-link" href={item.workspace_kind === "PERSONAL"
                    ? `/workspace/${item.workspace_id}/finance` : `/workspace/${item.workspace_id}`}>{item.workspaces.name}</RouteLink>
                </div>
                <div className="workspace-row-links">
                  {pendingCount > 0 && (
                    <span className="overview-stat-pill">{pendingCount} tertunda</span>
                  )}
                  <span className="role-label">{positionLabels[item.position]}</span>
                  {item.workspace_kind === "ORGANISASI" && <RouteLink href={`/workspace/${item.workspace_id}${item.role === "ADMIN" ? "#anggota" : "#sub-event"}`}>
                    {item.role === "ADMIN" ? "Kelola workspace" : "Sub-event"}
                  </RouteLink>}
                </div>
              </li>
            );
          })}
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
