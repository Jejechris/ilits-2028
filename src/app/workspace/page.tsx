import { RouteLink } from "@/components/route-link";
import { can, positionLabels } from "@/modules/access/policy";
import { requireItsSession } from "@/modules/access/server";
import { getJakartaCountdown } from "@/modules/event/rundown-utils";
import { rupiah, sumDecimalStrings } from "@/modules/finance/types";
import { NameForm } from "./workspace-forms";

export default async function WorkspacePage() {
  const { supabase, user } = await requireItsSession();
  const [{ data, error }, execResult, subEventsResult] = await Promise.all([
    supabase
      .from("workspace_members")
      .select("workspace_id, role, position, workspace_kind, workspaces!inner(name)")
      .eq("user_id", user.id),
    supabase.rpc("workspace_executive_overview"),
    supabase
      .from("event_sub_events")
      .select("id, workspace_id, name, event_date"),
  ]);

  const workspaces = data?.filter(({ workspace_id: workspaceId, role, position, workspace_kind: kind }) =>
    can({ workspaceId, role, position, kind }, workspaceId, "workspace.read"),
  ).sort((a, b) => a.workspaces.name.localeCompare(b.workspaces.name, "id"));
  const hasPersonal = workspaces?.some((item) => item.workspace_kind === "PERSONAL");
  const orgWorkspaces = workspaces?.filter((item) => item.workspace_kind === "ORGANISASI") ?? [];
  const orgWorkspaceIds = new Set(orgWorkspaces.map((item) => item.workspace_id));

  const execRows = (execResult.data ?? []).filter((item) => orgWorkspaceIds.has(item.workspace_id));
  const execByWorkspace = new Map(execRows.map((item) => [item.workspace_id, item]));
  const canSeeOrgFinance = execRows.some((item) => item.can_access_finance);
  const financeOrgCount = execRows.filter((item) => item.can_access_finance).length;
  const totalBalance = sumDecimalStrings(
    execRows
      .filter((item): item is typeof item & { balance: string } => item.can_access_finance && item.balance !== null)
      .map((item) => item.balance),
  );
  const totalPendingFinance = execRows.reduce(
    (sum, item) => sum + (item.can_access_finance ? item.pending_finance_count : 0),
    0,
  );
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

  const subEvents = (subEventsResult.data ?? []).filter((item) => orgWorkspaceIds.has(item.workspace_id));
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
          {canSeeOrgFinance && (
            <div className="overview-stat" data-tone="finance">
              <div className="stat-head-row">
                <span className="overview-stat-label">Total saldo organisasi</span>
                <span className="stat-icon-box" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" /><path d="M16 12h.01M3 10h18" /></svg>
                </span>
              </div>
              <strong className="overview-stat-value">{rupiah(totalBalance)}</strong>
              <span className="overview-stat-hint">Akumulasi {financeOrgCount} organisasi terverifikasi</span>
            </div>
          )}
          <div className="overview-stat" data-tone="event">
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
          <div className="overview-stat" data-tone="feed">
            <div className="stat-head-row">
              <span className="overview-stat-label">Persetujuan tertunda</span>
              <span className="stat-icon-box" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
              </span>
            </div>
            <strong className="overview-stat-value">{totalPending}</strong>
            {totalPending > 0 ? (
              <span className="overview-stat-pill">
                {canSeeOrgFinance
                  ? `${totalPendingFinance} kas · ${totalPendingProgress} progres`
                  : `${totalPendingProgress} progres`}
              </span>
            ) : (
              <span className="overview-stat-hint">Semua antrean persetujuan bersih</span>
            )}
          </div>
          <div className="overview-stat" data-tone="docs">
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
            const pendingCount = (exec?.can_access_finance ? exec.pending_finance_count : 0) + (exec?.pending_progress_count ?? 0);
            const stationNote = exec && exec.stations_total > 0 ? ` · ${exec.stations_ready}/${exec.stations_total} pos` : "";
            const balanceNote = exec?.can_access_finance && exec.balance !== null ? ` · ${rupiah(exec.balance)}` : "";
            return (
              <li key={item.workspace_id} className="workspace-list-item">
                <div className="workspace-row-title">
                  <span className="workspace-type">
                    {item.workspace_kind === "PERSONAL"
                      ? "Personal"
                      : `Organisasi${balanceNote} · ${eventCount} sub-event${stationNote}`}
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
          Minta PO, BPH, Kadiv, atau Wakadiv menambahkan email ITS kamu ke roster organisasi ILITS 2028 — kamu tidak perlu membuat workspace personal untuk bergabung ke kepanitiaan.
        </p>
      )}
      {!error && !hasPersonal && <section className="personal-workspace" aria-labelledby="personal-workspace-heading">
        <h2 id="personal-workspace-heading">Workspace personal</h2>
        <p className="team-muted">Opsional — khusus untuk catatan kas pribadi kamu sendiri, terpisah dari workspace organisasi panitia ILITS 2028.</p>
        <NameForm />
      </section>}
    </main>
  );
}
