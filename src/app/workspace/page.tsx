import { RouteLink } from "@/components/route-link";
import type { AccessibleWorkspaceItem } from "@/lib/supabase/database";
import { can, positionLabels } from "@/modules/access/policy";
import { requireItsSession } from "@/modules/access/server";
import { rupiah, sumDecimalStrings } from "@/modules/finance/types";
import { NameForm, UnitWorkspaceForm } from "./workspace-forms";

function getPendingCount(item: AccessibleWorkspaceItem): number {
  return (item.can_access_finance ? item.pending_finance_count : 0) + item.pending_progress_count;
}

function OrgMetrics({ item }: { item: AccessibleWorkspaceItem }) {
  return (
    <div className="unit-metrics">
      <span>{item.member_count} anggota</span>
      <span>{item.sub_event_count} sub-event</span>
      {item.unit_type !== "SUB_DIVISION" && item.child_count > 0 && (
        <span>{item.child_count} {item.unit_type === "EXECUTIVE" ? "divisi" : "sub-divisi"}</span>
      )}
      {item.stations_total > 0 && (
        <span>{item.stations_ready}/{item.stations_total} pos siap</span>
      )}
      {item.tasks_total > 0 && (
        <span>progres {item.tasks_avg_progress}%</span>
      )}
      {item.can_access_finance && item.balance !== null && (
        <strong className="unit-metric-balance">{rupiah(item.balance)}</strong>
      )}
    </div>
  );
}

function OrgActions({ item }: { item: AccessibleWorkspaceItem }) {
  return (
    <div className="unit-actions">
      <RouteLink className="unit-action-link" href={`/workspace/${item.workspace_id}`}>
        Buka workspace
      </RouteLink>
      {item.can_access_finance && (
        <RouteLink className="unit-action-link" href={`/workspace/${item.workspace_id}/finance`}>
          Keuangan
        </RouteLink>
      )}
      {item.role === "ADMIN" && (
        <RouteLink className="unit-action-link" href={`/workspace/${item.workspace_id}#anggota`}>
          Kelola workspace
        </RouteLink>
      )}
    </div>
  );
}

function SubDivisionNode({
  item,
  standalone = false,
}: {
  item: AccessibleWorkspaceItem;
  standalone?: boolean;
}) {
  const pendingCount = getPendingCount(item);
  return (
    <li className={standalone ? "workspace-unit-card workspace-sub-standalone" : "workspace-sub-row"}>
      <div className="unit-card-head">
        <div className="unit-card-title-wrap">
          <div className="unit-pill-row">
            <span className="unit-pill" data-unit="SUB_DIVISION">Sub-Divisi</span>
            {standalone && item.parent_name && (
              <span className="unit-parent-note">Divisi: {item.parent_name}</span>
            )}
            {item.inherited && <span className="inherited-pill">Pengawasan</span>}
          </div>
          <RouteLink className="workspace-link unit-title-link" href={`/workspace/${item.workspace_id}`}>
            {item.name}
          </RouteLink>
        </div>
        <div className="unit-head-badges">
          {pendingCount > 0 && <span className="overview-stat-pill">{pendingCount} tertunda</span>}
          <span className="role-label">{positionLabels[item.position]}</span>
        </div>
      </div>
      <div className="unit-card-foot">
        <OrgMetrics item={item} />
        <OrgActions item={item} />
      </div>
    </li>
  );
}

function DivisionNode({
  item,
  subDivisions,
  standalone = false,
}: {
  item: AccessibleWorkspaceItem;
  subDivisions: AccessibleWorkspaceItem[];
  standalone?: boolean;
}) {
  const pendingCount = getPendingCount(item);
  return (
    <article className="workspace-unit-card workspace-division-card">
      <div className="unit-card-head">
        <div className="unit-card-title-wrap">
          <div className="unit-pill-row">
            <span className="unit-pill" data-unit="DIVISION">Divisi</span>
            {standalone && item.parent_name && (
              <span className="unit-parent-note">Induk: {item.parent_name}</span>
            )}
            {item.inherited && <span className="inherited-pill">Pengawasan</span>}
          </div>
          <RouteLink className="workspace-link unit-title-link" href={`/workspace/${item.workspace_id}`}>
            {item.name}
          </RouteLink>
        </div>
        <div className="unit-head-badges">
          {pendingCount > 0 && <span className="overview-stat-pill">{pendingCount} tertunda</span>}
          <span className="role-label">{positionLabels[item.position]}</span>
        </div>
      </div>
      <div className="unit-card-foot">
        <OrgMetrics item={item} />
        <OrgActions item={item} />
      </div>
      {item.can_create_child && (
        <details className="unit-create-panel">
          <summary>+ Buat Sub-Divisi</summary>
          <UnitWorkspaceForm parentWorkspace={item.workspace_id} unitType="SUB_DIVISION" />
        </details>
      )}
      {subDivisions.length > 0 && (
        <ul className="workspace-sub-list" aria-label={`Sub-Divisi di bawah ${item.name}`}>
          {subDivisions.map((sub) => (
            <SubDivisionNode key={sub.workspace_id} item={sub} />
          ))}
        </ul>
      )}
    </article>
  );
}

export default async function WorkspacePage() {
  const { supabase } = await requireItsSession();
  const { data, error } = await supabase.rpc("workspace_list_accessible");

  const profile = data?.profile ?? null;
  const workspaces = (data?.workspaces ?? []).filter((item) =>
    can(
      {
        workspaceId: item.workspace_id,
        role: item.role,
        position: item.position,
        kind: item.kind,
      },
      item.workspace_id,
      "workspace.read",
    ),
  );

  const orgWorkspaces = workspaces.filter((item) => item.kind === "ORGANISASI");
  const personalWorkspaces = workspaces.filter((item) => item.kind === "PERSONAL");
  const hasPersonal = personalWorkspaces.length > 0;

  const canSeeOrgFinance = orgWorkspaces.some((w) => w.can_access_finance);
  const financeOrgCount = orgWorkspaces.filter((w) => w.can_access_finance).length;
  const totalBalance = sumDecimalStrings(
    orgWorkspaces
      .filter((w): w is AccessibleWorkspaceItem & { balance: string } => w.can_access_finance && w.balance !== null)
      .map((w) => w.balance),
  );
  const totalPendingFinance = orgWorkspaces.reduce(
    (sum, w) => sum + (w.can_access_finance ? w.pending_finance_count : 0),
    0,
  );
  const totalPendingProgress = orgWorkspaces.reduce((sum, w) => sum + w.pending_progress_count, 0);
  const totalPending = totalPendingFinance + totalPendingProgress;

  const totalStations = orgWorkspaces.reduce((sum, w) => sum + w.stations_total, 0);
  const readyStations = orgWorkspaces.reduce((sum, w) => sum + w.stations_ready, 0);
  const totalTasks = orgWorkspaces.reduce((sum, w) => sum + w.tasks_total, 0);
  const weightedTaskSum = orgWorkspaces.reduce((sum, w) => sum + w.tasks_avg_progress * w.tasks_total, 0);
  const avgTaskProgress = totalTasks > 0 ? Math.round(weightedTaskSum / totalTasks) : 0;
  const stationReadiness = totalStations > 0 ? Math.round((readyStations / totalStations) * 100) : 0;
  const overallReadiness =
    totalStations > 0 && totalTasks > 0
      ? Math.round((stationReadiness + avgTaskProgress) / 2)
      : totalStations > 0
        ? stationReadiness
        : avgTaskProgress;
  const totalSubEvents = orgWorkspaces.reduce((sum, w) => sum + w.sub_event_count, 0);

  // Bangun pohon hierarki 3 tingkat: EXECUTIVE -> DIVISION -> SUB_DIVISION
  const orgById = new Map(orgWorkspaces.map((w) => [w.workspace_id, w]));
  const executiveNodes = orgWorkspaces.filter((w) => w.unit_type === "EXECUTIVE" || w.unit_type === null);
  const divisionNodes = orgWorkspaces.filter((w) => w.unit_type === "DIVISION");
  const subDivisionNodes = orgWorkspaces.filter((w) => w.unit_type === "SUB_DIVISION");

  const divisionsByExec = new Map<string, AccessibleWorkspaceItem[]>();
  const standaloneDivisions: AccessibleWorkspaceItem[] = [];
  for (const div of divisionNodes) {
    if (div.parent_workspace_id && orgById.has(div.parent_workspace_id)) {
      const list = divisionsByExec.get(div.parent_workspace_id) ?? [];
      list.push(div);
      divisionsByExec.set(div.parent_workspace_id, list);
    } else {
      standaloneDivisions.push(div);
    }
  }

  const subDivisionsByDiv = new Map<string, AccessibleWorkspaceItem[]>();
  const standaloneSubDivisions: AccessibleWorkspaceItem[] = [];
  for (const sub of subDivisionNodes) {
    if (sub.parent_workspace_id && orgById.has(sub.parent_workspace_id)) {
      const list = subDivisionsByDiv.get(sub.parent_workspace_id) ?? [];
      list.push(sub);
      subDivisionsByDiv.set(sub.parent_workspace_id, list);
    } else {
      standaloneSubDivisions.push(sub);
    }
  }

  return (
    <main id="konten" className="workspace page-surface" tabIndex={-1}>
      <header className="page-heading">
        <h1>Workspace panitia</h1>
        {profile && (
          <p className="workspace-welcome">
            {profile.full_name ? (
              <>
                Halo, <strong>{profile.full_name}</strong>{" "}
                <span className="workspace-username">@{profile.username}</span>
              </>
            ) : (
              <>
                Masuk sebagai <span className="workspace-username">@{profile.username}</span>
              </>
            )}
          </p>
        )}
        <p className="description">Pilih workspace untuk membuka sub-event, koordinasi unit, atau catatan kas.</p>
      </header>

      {!error && profile && !profile.password_configured && (
        <aside className="password-banner" aria-label="Pengaturan password akun">
          <p>
            Akun belum memiliki password. Atur nama lengkap &amp; password sekarang agar login berikutnya cukup pakai NRP + password.
          </p>
          <RouteLink href="/setup-password" className="secondary password-banner-cta">
            Atur nama &amp; password
          </RouteLink>
        </aside>
      )}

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
              <span className="overview-stat-hint">Akumulasi {financeOrgCount} unit terverifikasi</span>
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
                : `${totalSubEvents} sub-event tercatat`}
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
            <strong className="overview-stat-value">{workspaces.length}</strong>
            <span className="overview-stat-hint">
              {`${orgWorkspaces.length} organisasi${hasPersonal ? " · 1 personal" : ""} · ${totalSubEvents} sub-event`}
            </span>
          </div>
        </section>
      )}

      {error ? (
        <p role="alert" className="error">Daftar workspace belum dapat dimuat. Muat ulang halaman.</p>
      ) : workspaces.length > 0 ? (
        <div className="workspace-hub-sections">
          {orgWorkspaces.length > 0 && (
            <section className="workspace-tree" aria-label="Struktur hierarki workspace organisasi">
              {executiveNodes.map((exec) => {
                const childDivisions = divisionsByExec.get(exec.workspace_id) ?? [];
                const pendingCount = getPendingCount(exec);
                return (
                  <div key={exec.workspace_id} className="workspace-exec-group">
                    <article className="workspace-unit-card workspace-exec-card">
                      <div className="unit-card-head">
                        <div className="unit-card-title-wrap">
                          <div className="unit-pill-row">
                            <span className="unit-pill" data-unit="EXECUTIVE">Eksekutif · PO &amp; BPH</span>
                          </div>
                          <RouteLink className="workspace-link unit-title-link unit-title-exec" href={`/workspace/${exec.workspace_id}`}>
                            {exec.name}
                          </RouteLink>
                        </div>
                        <div className="unit-head-badges">
                          {pendingCount > 0 && <span className="overview-stat-pill">{pendingCount} tertunda</span>}
                          <span className="role-label">{positionLabels[exec.position]}</span>
                        </div>
                      </div>
                      <div className="unit-card-foot">
                        <OrgMetrics item={exec} />
                        <OrgActions item={exec} />
                      </div>
                      {exec.can_create_child && (
                        <details className="unit-create-panel">
                          <summary>+ Buat Divisi</summary>
                          <UnitWorkspaceForm parentWorkspace={exec.workspace_id} unitType="DIVISION" />
                        </details>
                      )}
                    </article>

                    {childDivisions.length > 0 && (
                      <div className="workspace-branch" aria-label={`Divisi di bawah ${exec.name}`}>
                        {childDivisions.map((div) => (
                          <DivisionNode
                            key={div.workspace_id}
                            item={div}
                            subDivisions={subDivisionsByDiv.get(div.workspace_id) ?? []}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {standaloneDivisions.map((div) => (
                <DivisionNode
                  key={div.workspace_id}
                  item={div}
                  subDivisions={subDivisionsByDiv.get(div.workspace_id) ?? []}
                  standalone
                />
              ))}

              {standaloneSubDivisions.length > 0 && (
                <ul className="workspace-standalone-subs" aria-label="Workspace Sub-Divisi">
                  {standaloneSubDivisions.map((sub) => (
                    <SubDivisionNode key={sub.workspace_id} item={sub} standalone />
                  ))}
                </ul>
              )}
            </section>
          )}

          {personalWorkspaces.length > 0 && (
            <section className="workspace-personal-section" aria-label="Workspace personal aktif">
              <ul className="workspace-list">
                {personalWorkspaces.map((item) => (
                  <li key={item.workspace_id} className="workspace-list-item">
                    <div className="workspace-row-title">
                      <span className="workspace-type">
                        Personal{item.balance !== null ? ` · ${rupiah(item.balance)}` : ""}
                      </span>
                      <RouteLink className="workspace-link" href={`/workspace/${item.workspace_id}/finance`}>
                        {item.name}
                      </RouteLink>
                    </div>
                    <div className="workspace-row-links">
                      <span className="role-label">{positionLabels[item.position]}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      ) : (
        <p className="empty">
          <strong>Belum ada workspace yang ditugaskan</strong>
          Minta PO, BPH, Kadiv, atau Wakadiv menambahkan email ITS kamu ke roster organisasi ILITS 2028 — kamu tidak perlu membuat workspace personal untuk bergabung ke kepanitiaan.
        </p>
      )}

      {!error && !hasPersonal && (
        <section className="personal-workspace" aria-labelledby="personal-workspace-heading">
          <h2 id="personal-workspace-heading">Workspace personal</h2>
          <p className="team-muted">Opsional — khusus untuk catatan kas pribadi kamu sendiri, terpisah dari workspace organisasi panitia ILITS 2028.</p>
          <NameForm />
        </section>
      )}
    </main>
  );
}
