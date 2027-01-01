import { Reveal } from "@/components/motion-primitives";
import { RouteLink } from "@/components/route-link";
import type { AccessibleWorkspaceItem, WorkspaceHighlights } from "@/lib/supabase/database";
import {
  commandTrackShortLabels,
  ILITS_2028_TARGET_SDM,
} from "@/modules/access/org-blueprint";
import { can, orgUnitShortLabels, positionLabels, type Position } from "@/modules/access/policy";
import { requireItsSession } from "@/modules/access/server";
import { feedKindLabels } from "@/modules/feed/types";
import { rupiah, sumDecimalStrings } from "@/modules/finance/types";
import { NameForm, UnitWorkspaceForm } from "./workspace-forms";

const POSITION_RANK: Record<Position, number> = {
  PO: 1,
  BPH: 2,
  KADIV: 3,
  WAKADIV: 4,
  KASUBDIV: 5,
  WAKASUBDIV: 6,
  STAFF_AHLI: 7,
  STAFF: 8,
  OWNER: 9,
};

function getPendingCount(item: AccessibleWorkspaceItem): number {
  return (item.can_access_finance ? item.pending_finance_count : 0) + item.pending_progress_count;
}

/** Memilih unit organisasi utama panitia (prioritas keanggotaan langsung, lalu jabatan tertinggi). */
function pickPrimaryOrgWorkspace(items: AccessibleWorkspaceItem[]): AccessibleWorkspaceItem | null {
  if (items.length === 0) return null;
  return [...items].sort((a, b) => {
    if (a.inherited !== b.inherited) return a.inherited ? 1 : -1;
    const rankDiff = POSITION_RANK[a.position] - POSITION_RANK[b.position];
    if (rankDiff !== 0) return rankDiff;
    return a.name.localeCompare(b.name, "id");
  })[0] ?? null;
}

/** Memformat stempel waktu pengumuman dalam WIB secara ringkas dan stabil. */
function formatAnnouncementTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return `${new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }).format(date)} WIB`;
  } catch {
    return "";
  }
}

function OrgMetrics({ item }: { item: AccessibleWorkspaceItem }) {
  const quotaTotal = item.headcount_quota_total ?? 0;
  return (
    <div className="unit-metrics">
      <span>
        {quotaTotal > 0 ? `${item.member_count}/${quotaTotal} SDM` : `${item.member_count} anggota`}
      </span>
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
    <li className={standalone ? "workspace-unit-card workspace-sub-standalone cv-auto" : "workspace-sub-row"}>
      <div className="unit-card-head">
        <div className="unit-card-title-wrap">
          <div className="unit-pill-row">
            <span className="unit-pill" data-unit="SUB_DIVISION">Sub-Divisi</span>
            {item.command_track && item.command_track !== "PERSONAL" && (
              <span className="inherited-pill">{commandTrackShortLabels[item.command_track]}</span>
            )}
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
    <article className="workspace-unit-card workspace-division-card cv-auto">
      <div className="unit-card-head">
        <div className="unit-card-title-wrap">
          <div className="unit-pill-row">
            <span className="unit-pill" data-unit="DIVISION">Divisi</span>
            {item.command_track && item.command_track !== "PERSONAL" && (
              <span className="inherited-pill">{commandTrackShortLabels[item.command_track]}</span>
            )}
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
  const highlights: WorkspaceHighlights = data?.highlights ?? {
    latest_global_announcement: null,
    global_announcements_count: 0,
    requests_mine_active: 0,
    requests_inbox_pending: 0,
    requests_org_active: 0,
  };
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

  const primaryOrg = pickPrimaryOrgWorkspace(orgWorkspaces);
  const isExecutiveUser = orgWorkspaces.some((w) => w.position === "PO" || w.position === "BPH");
  const isStaffFocused = orgWorkspaces.length > 0 && orgWorkspaces.every(
    (w) => w.position === "STAFF" || w.position === "STAFF_AHLI",
  );

  const canSeeOrgFinance = orgWorkspaces.some((w) => w.can_access_finance);
  const canAccessRecruitment = orgWorkspaces.some((w) => w.position !== "STAFF" && w.position !== "OWNER");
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
  const totalHeadcountFilled = orgWorkspaces.reduce((sum, w) => sum + w.member_count, 0);
  const totalHeadcountQuota = orgWorkspaces.reduce((sum, w) => sum + (w.headcount_quota_total ?? 0), 0);
  const internalHeadcount = orgWorkspaces
    .filter((w) => w.command_track === "INTERNAL")
    .reduce((sum, w) => sum + w.member_count, 0);
  const externalHeadcount = orgWorkspaces
    .filter((w) => w.command_track === "EXTERNAL")
    .reduce((sum, w) => sum + w.member_count, 0);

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

  const latestAnnouncement = highlights.latest_global_announcement;
  const needsAck = Boolean(latestAnnouncement && !latestAnnouncement.acknowledged_by_me);
  const inboxPending = highlights.requests_inbox_pending;
  const mineActive = highlights.requests_mine_active;
  const orgActive = highlights.requests_org_active;
  const hasNoExecutiveUnit = orgWorkspaces.length > 0 && executiveNodes.length === 0;
  const showUnitSpotlight = !error && Boolean(primaryOrg) && (isStaffFocused || hasNoExecutiveUnit);

  const heroRoleSummary = primaryOrg
    ? isExecutiveUser
      ? `Mengawasi ${orgWorkspaces.length} unit organisasi · ${totalSubEvents} sub-event aktif. Pantau pengumuman pusat, antrean persetujuan, dan kesiapan seluruh divisi.`
      : isStaffFocused
        ? `Bertugas aktif di ${primaryOrg.name}${primaryOrg.parent_name ? ` · Divisi ${primaryOrg.parent_name}` : ""}. Cek arahan pengumuman pusat, progres pos lapangan, atau ajukan request ke divisi lain.`
        : `Mengelola ${primaryOrg.name}${orgWorkspaces.length > 1 ? ` dan ${orgWorkspaces.length - 1} unit terkait` : ""} · ${totalSubEvents} sub-event. Pantau pengumuman pusat, persetujuan divisi, dan progres operasional.`
    : "Pilih workspace untuk membuka sub-event, koordinasi unit, atau catatan kas.";

  return (
    <main id="konten" className="workspace page-surface" tabIndex={-1}>
      <div className="bezel-shell-dark hub-hero-bezel">
        <header className="hub-hero">
          <div className="hub-hero-main">
            <div className="hub-hero-eyebrow">
              <span className="hub-hero-kicker">
                <span className="hub-hero-dot" data-alert={needsAck || inboxPending > 0 ? "true" : "false"} aria-hidden="true" />
                Mission Control · ILITS 2028
              </span>
              {primaryOrg && (
                <span className="hub-hero-role">
                  {positionLabels[primaryOrg.position]}
                  {primaryOrg.unit_type ? ` · ${orgUnitShortLabels[primaryOrg.unit_type]}` : ""}
                </span>
              )}
            </div>

            <h1>Workspace panitia</h1>

            {profile && (
              <p className="hub-hero-greeting">
                {profile.full_name ? (
                  <>
                    Halo, <strong>{profile.full_name}</strong>{" "}
                    <span className="hub-hero-username">@{profile.username}</span>
                  </>
                ) : (
                  <>
                    Masuk sebagai <span className="hub-hero-username">@{profile.username}</span>
                  </>
                )}
              </p>
            )}
            <p className="hub-hero-summary">{heroRoleSummary}</p>
          </div>

          <div className="hub-hero-actions">
            <div className="hub-hero-btn-group">
              <RouteLink href="/workspace/announcements" className="hub-hero-btn hub-hero-btn-primary">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" />
                  <path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.4" />
                  <circle cx="12" cy="12" r="2" />
                  <path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.4" />
                  <path d="M19.1 4.9C23 8.8 23 15.2 19.1 19.1" />
                </svg>
                <span>Pengumuman Pusat</span>
                {needsAck && <span className="hub-hero-pill-alert">Baru</span>}
                <span className="btn-trail-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                    <path d="M7 17 17 7" />
                    <path d="M8 7h9v9" />
                  </svg>
                </span>
              </RouteLink>
              <RouteLink href="/workspace/requests" className="hub-hero-btn hub-hero-btn-secondary">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                  <path d="M8 9h8M8 13h5" />
                </svg>
                <span>Request Divisi</span>
                {inboxPending > 0 && <span className="hub-hero-pill-count">{inboxPending}</span>}
                <span className="btn-trail-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                    <path d="M7 17 17 7" />
                    <path d="M8 7h9v9" />
                  </svg>
                </span>
              </RouteLink>
            </div>
            {!error && orgWorkspaces.length > 0 && (
              <p className="hub-hero-telemetry">
                <span>{orgWorkspaces.length} unit aktif</span>
                <span aria-hidden="true">·</span>
                <span>{highlights.global_announcements_count} pengumuman pusat</span>
                {inboxPending > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="hub-hero-telemetry-amber">{inboxPending} request menunggu</span>
                  </>
                )}
              </p>
            )}
          </div>
        </header>
      </div>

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
        <section aria-label="Sorotan langsung lintas divisi" className="hub-highlight-strip stagger-children">
          <article className="hub-highlight-card hub-highlight-announce" data-urgent={needsAck ? "true" : "false"}>
            <div className="hub-highlight-head">
              <span className="hub-highlight-label">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" />
                  <path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.4" />
                  <circle cx="12" cy="12" r="2" />
                  <path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.4" />
                  <path d="M19.1 4.9C23 8.8 23 15.2 19.1 19.1" />
                </svg>
                Pengumuman Pusat Terbaru
              </span>
              {latestAnnouncement ? (
                needsAck ? (
                  <span className="hub-badge hub-badge-amber">Perlu konfirmasi</span>
                ) : (
                  <span className="hub-badge hub-badge-emerald">Sudah dikonfirmasi</span>
                )
              ) : (
                <span className="hub-badge hub-badge-neutral">Kanal Pusat</span>
              )}
            </div>

            {latestAnnouncement ? (
              <div className="hub-highlight-body">
                <div className="hub-announce-meta-top">
                  <span className="hub-kind-tag">{feedKindLabels[latestAnnouncement.kind]}</span>
                  {formatAnnouncementTime(latestAnnouncement.created_at) && (
                    <time className="hub-announce-time" dateTime={latestAnnouncement.created_at}>
                      {formatAnnouncementTime(latestAnnouncement.created_at)}
                    </time>
                  )}
                </div>
                <h2 className="hub-highlight-title">{latestAnnouncement.title}</h2>
                <p className="hub-announce-author">
                  Oleh <strong>{latestAnnouncement.author}</strong>
                  <span aria-hidden="true"> · </span>
                  <span className="hub-tabular">{latestAnnouncement.ack_count} konfirmasi baca</span>
                </p>
              </div>
            ) : (
              <div className="hub-highlight-body">
                <h2 className="hub-highlight-title hub-highlight-empty-title">Belum ada pengumuman pusat</h2>
                <p className="hub-highlight-desc">
                  Arahan resmi dari PO dan BPH untuk seluruh panitia akan muncul langsung di panel ini.
                </p>
              </div>
            )}

            <div className="hub-highlight-foot">
              <span className="hub-highlight-foot-meta">
                {highlights.global_announcements_count > 0
                  ? `${highlights.global_announcements_count} pengumuman pusat aktif`
                  : "Pantau arahan resmi satu pintu"}
              </span>
              <RouteLink href="/workspace/announcements" className="hub-highlight-cta">
                {needsAck ? "Buka & konfirmasi" : "Buka Pengumuman"}
                <span aria-hidden="true">→</span>
              </RouteLink>
            </div>
          </article>

          <article className="hub-highlight-card hub-highlight-requests" data-has-inbox={inboxPending > 0 ? "true" : "false"}>
            <div className="hub-highlight-head">
              <span className="hub-highlight-label">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                  <path d="M8 9h8M8 13h5" />
                </svg>
                Request Lintas Divisi
              </span>
              {inboxPending > 0 ? (
                <span className="hub-badge hub-badge-amber">{inboxPending} perlu persetujuan divisi</span>
              ) : mineActive > 0 ? (
                <span className="hub-badge hub-badge-emerald">{mineActive} request aktif</span>
              ) : (
                <span className="hub-badge hub-badge-neutral">Antrean bersih</span>
              )}
            </div>

            <div className={isExecutiveUser ? "hub-request-kpis hub-request-kpis-3" : "hub-request-kpis"}>
              <div className="hub-request-kpi" data-highlight={inboxPending > 0 ? "amber" : undefined}>
                <strong className="hub-request-kpi-value">{inboxPending}</strong>
                <span className="hub-request-kpi-label">Menunggu approval divisi</span>
              </div>
              <div className="hub-request-kpi">
                <strong className="hub-request-kpi-value">{mineActive}</strong>
                <span className="hub-request-kpi-label">Request aktif saya</span>
              </div>
              {isExecutiveUser && (
                <div className="hub-request-kpi">
                  <strong className="hub-request-kpi-value">{orgActive}</strong>
                  <span className="hub-request-kpi-label">Aktif se-organisasi</span>
                </div>
              )}
            </div>

            <div className="hub-highlight-foot">
              <span className="hub-highlight-foot-meta">
                {inboxPending > 0
                  ? "Segera tinjau permintaan masuk untuk unitmu"
                  : "Ajukan desain, publikasi, surat, logistik, atau dukungan acara"}
              </span>
              <RouteLink href="/workspace/requests" className="hub-highlight-cta">
                {inboxPending > 0 ? "Tinjau persetujuan" : "Buka Request"}
                <span aria-hidden="true">→</span>
              </RouteLink>
            </div>
          </article>
        </section>
      )}

      {!error && orgWorkspaces.length > 0 && (
        <nav aria-label="Pusat Modul Lintas Divisi" className="hub-module-dock">
          <div className="hub-module-dock-head">
            <span className="hub-module-dock-dot" aria-hidden="true" />
            <span className="hub-module-dock-label">Pusat Modul Lintas Divisi</span>
          </div>
          <div className="hub-module-dock-links">
            <RouteLink href="/workspace/meetings" className="hub-module-pill">
              <svg className="hub-module-pill-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="7" height="7" rx="1" />
                <rect x="14" y="3" width="7" height="7" rx="1" />
                <rect x="3" y="14" width="7" height="7" rx="1" />
                <path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h2" />
              </svg>
              <span>Rapat QR &amp; Notulensi</span>
            </RouteLink>
            <RouteLink href="/workspace/timeline" className="hub-module-pill">
              <svg className="hub-module-pill-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3.5 2" />
                <path d="M12 3v2M21 12h-2M12 19v2M5 12H3" />
              </svg>
              <span>Timeline &amp; Radar Beban</span>
            </RouteLink>
            <RouteLink href="/workspace/reports" className="hub-module-pill">
              <svg className="hub-module-pill-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 3v18h18" />
                <rect x="7" y="12" width="3" height="6" rx=".75" />
                <rect x="12" y="8" width="3" height="10" rx=".75" />
                <rect x="17" y="5" width="3" height="13" rx=".75" />
              </svg>
              <span>Laporan Kinerja</span>
            </RouteLink>
            {canAccessRecruitment && (
              <RouteLink href="/workspace/recruitment" className="hub-module-pill">
                <svg className="hub-module-pill-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="m16 11 2 2 4-4" />
                </svg>
                <span>Oprec &amp; Penilaian</span>
              </RouteLink>
            )}
          </div>
        </nav>
      )}

      {showUnitSpotlight && primaryOrg && (
        <section className="hub-unit-spotlight" aria-label="Fokus penugasan unit aktif">
          <div className="hub-spotlight-copy">
            <div className="hub-spotlight-eyebrow">
              <span className="unit-pill" data-unit={primaryOrg.unit_type ?? "SUB_DIVISION"}>
                {primaryOrg.unit_type ? orgUnitShortLabels[primaryOrg.unit_type] : "Unit Aktif"}
              </span>
              {primaryOrg.parent_name && (
                <span className="unit-parent-note">Divisi {primaryOrg.parent_name}</span>
              )}
              <span className="role-label">{positionLabels[primaryOrg.position]}</span>
            </div>
            <h2>Fokus kerja di {primaryOrg.name}</h2>
            <p>
              {isStaffFocused
                ? "Semua tugas lapangan, pos, dokumen, dan pengumuman unitmu terkumpul di sini. Butuh dukungan desain, surat, atau logistik dari divisi lain? Kirim langsung lewat Request Divisi."
                : "Kelola koordinasi sub-event unitmu, periksa antrean persetujuan request masuk, dan pantau kesiapan pos anggota dari satu tempat."}
            </p>
          </div>
          <div className="hub-spotlight-actions">
            <RouteLink href={`/workspace/${primaryOrg.workspace_id}`} className="primary hub-spotlight-btn">
              Buka unit aktif
            </RouteLink>
            <RouteLink href={`/workspace/${primaryOrg.workspace_id}/docs`} className="secondary hub-spotlight-btn">
              Dokumen unit
            </RouteLink>
            <RouteLink href={`/workspace/requests?from=${primaryOrg.workspace_id}`} className="secondary hub-spotlight-btn">
              + Buat Request Divisi
            </RouteLink>
          </div>
        </section>
      )}

      {!error && orgWorkspaces.length > 0 && (
        <section aria-label="Ringkasan eksekutif lintas workspace" className="overview-strip stagger-children">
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
              <span className="overview-stat-label">Keterisian SDM &amp; unit</span>
              <span className="stat-icon-box" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>
              </span>
            </div>
            <strong className="overview-stat-value">
              {totalHeadcountFilled}/{totalHeadcountQuota > 0 ? totalHeadcountQuota : ILITS_2028_TARGET_SDM}
            </strong>
            <span className="overview-stat-hint">
              {`${orgWorkspaces.length} unit${hasPersonal ? " · 1 personal" : ""} · Int ${internalHeadcount} / Eks ${externalHeadcount} · ${totalSubEvents} sub-event`}
            </span>
          </div>
        </section>
      )}

      {error ? (
        <p role="alert" className="error">Daftar workspace belum dapat dimuat. Muat ulang halaman.</p>
      ) : workspaces.length > 0 ? (
        <Reveal>
          <div className="workspace-hub-sections">
            {orgWorkspaces.length > 0 && (
              <section className="workspace-tree" aria-label="Struktur hierarki workspace organisasi">
                <div className="hub-section-header">
                  <h2>{isExecutiveUser ? "Struktur organisasi & unit" : "Unit penugasan kamu"}</h2>
                  <span className="section-count">{orgWorkspaces.length}</span>
                </div>

                {executiveNodes.map((exec) => {
                  const childDivisions = divisionsByExec.get(exec.workspace_id) ?? [];
                  const pendingCount = getPendingCount(exec);
                  return (
                    <div key={exec.workspace_id} className="workspace-exec-group">
                      <article className="workspace-unit-card workspace-exec-card cv-auto">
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
              <div className="hub-section-header">
                <h2>Workspace personal</h2>
                <span className="section-count">{personalWorkspaces.length}</span>
              </div>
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
        </Reveal>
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
