import { Reveal } from "@/components/motion-primitives";
import { NavIcon } from "@/components/nav-icons";
import { QuickStartGuide } from "@/components/quick-start-guide";
import { RouteLink } from "@/components/route-link";
import type { AccessibleWorkspaceItem, WorkspaceHighlights } from "@/lib/supabase/database";
import {
  commandTrackShortLabels,
  ILITS_2028_TARGET_SDM,
} from "@/modules/access/org-blueprint";
import { can, orgUnitShortLabels, positionLabels } from "@/modules/access/policy";
import { fetchAccessibleWorkspaces, requireItsSession } from "@/modules/access/server";
import { feedKindLabels } from "@/modules/feed/types";
import { rupiah, sumDecimalStrings } from "@/modules/finance/types";
import {
  getFirstName,
  pickPrimaryWorkspace,
  resolveHomeProfile,
} from "@/modules/navigation/nav-config";
import { HomeTabs } from "./home-tabs";
import { NameForm, UnitWorkspaceForm } from "./workspace-forms";

function getPendingCount(item: AccessibleWorkspaceItem): number {
  return (item.can_access_finance ? item.pending_finance_count : 0) + item.pending_progress_count;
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
        Buka unit
      </RouteLink>
      {item.can_access_finance && (
        <RouteLink className="unit-action-link" href={`/workspace/${item.workspace_id}/finance`}>
          Keuangan
        </RouteLink>
      )}
      {item.role === "ADMIN" && (
        <RouteLink className="unit-action-link" href={`/workspace/${item.workspace_id}?tab=anggota`}>
          Anggota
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

function PersonalWorkspaceBlock({
  personalWorkspaces,
  showCreateForm,
}: {
  personalWorkspaces: AccessibleWorkspaceItem[];
  showCreateForm: boolean;
}) {
  if (personalWorkspaces.length === 0 && !showCreateForm) return null;

  return (
    <section className="workspace-personal-section" aria-label="Workspace personal">
      <div className="hub-section-header">
        <h2>Workspace personal</h2>
        {personalWorkspaces.length > 0 && (
          <span className="section-count">{personalWorkspaces.length}</span>
        )}
      </div>
      {personalWorkspaces.length > 0 ? (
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
      ) : (
        <div className="personal-workspace">
          <p className="team-muted">
            Opsional — ruang catatan kas pribadi kamu sendiri, terpisah dari kepanitiaan ILITS 2028.
          </p>
          <NameForm />
        </div>
      )}
    </section>
  );
}

export default async function WorkspacePage() {
  await requireItsSession();
  const shell = await fetchAccessibleWorkspaces();
  const data = shell?.data ?? null;
  const error = shell?.error ?? null;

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

  const primaryOrg = pickPrimaryWorkspace(orgWorkspaces);
  const homeProfile = resolveHomeProfile(orgWorkspaces.map((w) => w.position));
  const firstName = getFirstName(profile?.full_name, profile?.username);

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
  const effectiveQuota = totalHeadcountQuota > 0 ? totalHeadcountQuota : ILITS_2028_TARGET_SDM;
  const internalHeadcount = orgWorkspaces
    .filter((w) => w.command_track === "INTERNAL")
    .reduce((sum, w) => sum + w.member_count, 0);
  const externalHeadcount = orgWorkspaces
    .filter((w) => w.command_track === "EXTERNAL")
    .reduce((sum, w) => sum + w.member_count, 0);

  // Bangun pohon hierarki 3 tingkat: EXECUTIVE -> DIVISION -> SUB_DIVISION (untuk Tab Struktur & Unit)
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

  const passwordBanner = !error && profile && !profile.password_configured && (
    <aside className="password-banner" aria-label="Pengaturan password akun">
      <p>
        Akun belum memiliki password. Atur nama lengkap &amp; password sekarang agar login berikutnya cukup pakai NRP + password.
      </p>
      <RouteLink href="/setup-password" className="secondary password-banner-cta">
        Atur nama &amp; password
      </RouteLink>
    </aside>
  );

  // Kondisi belum ditugaskan ke unit organisasi mana pun (atau error)
  if (error || !primaryOrg) {
    return (
      <main id="konten" className="workspace page-surface" tabIndex={-1}>
        <header className="calm-home-header">
          <div className="calm-home-copy">
            <span className="calm-home-kicker">ILITS 2028 · Beranda Panitia</span>
            <h1>Workspace panitia</h1>
            {profile && (
              <p className="calm-home-sub">
                {profile.full_name ? (
                  <>Halo, <strong>{profile.full_name}</strong> · @{profile.username}</>
                ) : (
                  <>Masuk sebagai @{profile.username}</>
                )}
              </p>
            )}
          </div>
        </header>

        {passwordBanner}

        {error ? (
          <p role="alert" className="error">Daftar workspace belum dapat dimuat. Muat ulang halaman.</p>
        ) : (
          <>
            <div className="empty-home-card">
              <strong>Belum ada workspace yang ditugaskan</strong>
              <p>
                Minta PO, BPH, Kadiv, atau Wakadiv menambahkan email ITS kamu ke roster organisasi ILITS 2028 — kamu tidak perlu membuat workspace personal untuk bergabung ke kepanitiaan.
              </p>
            </div>
            <PersonalWorkspaceBlock
              personalWorkspaces={personalWorkspaces}
              showCreateForm={!hasPersonal}
            />
          </>
        )}
      </main>
    );
  }

  // =========================================================================
  // PROFIL A — STAFF & STAFF AHLI (Fokus Eksekusi Harian, Bebas Kebisingan)
  // =========================================================================
  if (homeProfile === "STAFF") {
    const secondaryUnits = orgWorkspaces.filter((w) => w.workspace_id !== primaryOrg.workspace_id);
    return (
      <main id="konten" className="workspace page-surface" tabIndex={-1}>
        <header className="calm-home-header">
          <div className="calm-home-copy">
            <span className="calm-home-kicker">Meja Kerja Hari Ini · ILITS 2028</span>
            <h1>Halo, {firstName}</h1>
            <p className="calm-home-sub">
              {profile?.full_name && <strong>{profile.full_name}</strong>}
              {profile?.full_name ? " · " : ""}
              <span className="role-pill role-pill-subtle">{positionLabels[primaryOrg.position]}</span>
              <span aria-hidden="true"> · </span>
              <span>{primaryOrg.name}</span>
              {primaryOrg.parent_name && <span> ({primaryOrg.parent_name})</span>}
            </p>
          </div>
          <div className="calm-home-cta">
            <RouteLink href={`/workspace/${primaryOrg.workspace_id}`} className="primary">
              Buka Unit Saya →
            </RouteLink>
          </div>
        </header>

        {passwordBanner}

        <QuickStartGuide
          profile="STAFF"
          primaryWorkspaceId={primaryOrg.workspace_id}
          primaryWorkspaceName={primaryOrg.name}
        />

        <section className="home-section-block" aria-label="Yang perlu dilakukan hari ini">
          <div className="home-section-head">
            <h2>Yang perlu dilakukan hari ini</h2>
            <p className="home-section-desc">Tiga hal utama agar kamu tidak ketinggalan info rapat, arahan, maupun tugas lintas divisi.</p>
          </div>

          <div className="action-today-grid stagger-children">
            <article className="action-today-card" data-tone="event">
              <div className="action-today-top">
                <span className="stat-icon-box" data-tone="event" aria-hidden="true">
                  <NavIcon name="meetings" className="action-today-icon" />
                </span>
                <span className="hub-badge hub-badge-neutral">Presensi &amp; Jadwal</span>
              </div>
              <div className="action-today-body">
                <h3>Rapat &amp; Presensi</h3>
                <p>Check-in rapat pakai QR atau kode 6-digit, baca notulensi, dan isi ketersediaan jam luangmu.</p>
              </div>
              <RouteLink href="/workspace/meetings" className="action-today-cta">
                Check-in QR / Lihat Jadwal →
              </RouteLink>
            </article>

            <article className="action-today-card" data-tone="feed" data-urgent={needsAck ? "true" : "false"}>
              <div className="action-today-top">
                <span className="stat-icon-box" data-tone="feed" aria-hidden="true">
                  <NavIcon name="global-feed" className="action-today-icon" />
                </span>
                {latestAnnouncement ? (
                  needsAck ? (
                    <span className="hub-badge hub-badge-amber">Perlu konfirmasi</span>
                  ) : (
                    <span className="hub-badge hub-badge-emerald">Sudah dibaca</span>
                  )
                ) : (
                  <span className="hub-badge hub-badge-neutral">Kanal Pusat</span>
                )}
              </div>
              <div className="action-today-body">
                <h3>Pengumuman Pusat</h3>
                <p>
                  {latestAnnouncement
                    ? latestAnnouncement.title
                    : "Belum ada pengumuman pusat terbaru dari PO & BPH."}
                </p>
              </div>
              <RouteLink href="/workspace/announcements" className="action-today-cta">
                {needsAck ? "Baca & Konfirmasi →" : "Buka Pengumuman →"}
              </RouteLink>
            </article>

            <article className="action-today-card" data-tone="docs">
              <div className="action-today-top">
                <span className="stat-icon-box" data-tone="docs" aria-hidden="true">
                  <NavIcon name="requests" className="action-today-icon" />
                </span>
                <span className="hub-badge hub-badge-neutral">
                  {mineActive > 0 ? `${mineActive} aktif` : "Siap diajukan"}
                </span>
              </div>
              <div className="action-today-body">
                <h3>Request &amp; Tugas Unit</h3>
                <p>Ajukan desain, surat, publikasi, atau pinjam logistik ke divisi lain dengan hitung mundur SLA otomatis.</p>
              </div>
              <RouteLink
                href={`/workspace/requests?from=${primaryOrg.workspace_id}`}
                className="action-today-cta"
              >
                Buat / Pantau Request →
              </RouteLink>
            </article>
          </div>
        </section>

        <section className="home-section-block" aria-label="Unit kerja saya">
          <div className="home-section-head">
            <h2>Unit kerja saya</h2>
          </div>

          <article className="my-unit-hero-card">
            <div className="my-unit-hero-main">
              <div className="unit-pill-row">
                <span className="unit-pill" data-unit={primaryOrg.unit_type ?? "SUB_DIVISION"}>
                  {primaryOrg.unit_type ? orgUnitShortLabels[primaryOrg.unit_type] : "Unit Aktif"}
                </span>
                {primaryOrg.command_track && primaryOrg.command_track !== "PERSONAL" && (
                  <span className="inherited-pill">{commandTrackShortLabels[primaryOrg.command_track]}</span>
                )}
                <span className="role-label">{positionLabels[primaryOrg.position]}</span>
              </div>
              <RouteLink
                href={`/workspace/${primaryOrg.workspace_id}`}
                className="my-unit-title-link"
              >
                {primaryOrg.name}
              </RouteLink>
              <p className="my-unit-meta">
                {primaryOrg.sub_event_count} sub-event aktif
                {primaryOrg.stations_total > 0
                  ? ` · ${primaryOrg.stations_ready}/${primaryOrg.stations_total} pos siap`
                  : ""}
                {primaryOrg.tasks_total > 0 ? ` · progres ${primaryOrg.tasks_avg_progress}%` : ""}
              </p>
            </div>

            <div className="my-unit-shortcuts">
              <RouteLink href={`/workspace/${primaryOrg.workspace_id}`} className="primary">
                Buka Unit
              </RouteLink>
              <RouteLink href={`/workspace/${primaryOrg.workspace_id}/docs`} className="secondary">
                Dokumen Drive/Canva
              </RouteLink>
              <RouteLink href={`/workspace/${primaryOrg.workspace_id}/feed`} className="secondary">
                Feed Unit
              </RouteLink>
              {canAccessRecruitment && (
                <RouteLink href="/workspace/recruitment" className="secondary">
                  Oprec &amp; Wawancara
                </RouteLink>
              )}
            </div>
          </article>

          {secondaryUnits.length > 0 && (
            <ul className="secondary-units-list" aria-label="Unit penugasan lainnya">
              {secondaryUnits.map((unit) => (
                <li key={unit.workspace_id} className="secondary-unit-row">
                  <RouteLink href={`/workspace/${unit.workspace_id}`} className="workspace-link">
                    {unit.name}
                  </RouteLink>
                  <span className="role-label">{positionLabels[unit.position]}</span>
                </li>
              ))}
            </ul>
          )}

          {personalWorkspaces.length > 0 && (
            <PersonalWorkspaceBlock personalWorkspaces={personalWorkspaces} showCreateForm={false} />
          )}
        </section>
      </main>
    );
  }

  // =========================================================================
  // PROFIL B — PIMPINAN UNIT (KADIV / WAKADIV / KASUBDIV / WAKASUBDIV)
  // =========================================================================
  if (homeProfile === "UNIT_LEADER") {
    const leaderTodayTab = (
      <div className="home-tab-stack">
        <section className="home-section-block" aria-label="Prioritas pimpinan hari ini">
          <div className="home-section-head">
            <h2>Prioritas pimpinan hari ini</h2>
            <p className="home-section-desc">Antrean persetujuan, koordinasi lapangan, dan jadwal unitmu dalam satu pandangan.</p>
          </div>

          <div className="action-today-grid stagger-children">
            <article className="action-today-card" data-tone="docs" data-urgent={inboxPending > 0 ? "true" : "false"}>
              <div className="action-today-top">
                <span className="stat-icon-box" data-tone="docs" aria-hidden="true">
                  <NavIcon name="requests" className="action-today-icon" />
                </span>
                {inboxPending > 0 ? (
                  <span className="hub-badge hub-badge-amber">{inboxPending} menunggu approval</span>
                ) : (
                  <span className="hub-badge hub-badge-emerald">Antrean bersih</span>
                )}
              </div>
              <div className="action-today-body">
                <h3>Request Masuk Divisi</h3>
                <p>
                  {inboxPending > 0
                    ? `Ada ${inboxPending} permintaan lintas divisi yang membutuhkan persetujuan unitmu.`
                    : `${mineActive} request aktif yang sedang dipantau unitmu.`}
                </p>
              </div>
              <RouteLink href="/workspace/requests" className="action-today-cta">
                {inboxPending > 0 ? "Tinjau Persetujuan →" : "Buka Request Divisi →"}
              </RouteLink>
            </article>

            <article className="action-today-card" data-tone="event">
              <div className="action-today-top">
                <span className="stat-icon-box" data-tone="event" aria-hidden="true">
                  <NavIcon name="meetings" className="action-today-icon" />
                </span>
                <span className="hub-badge hub-badge-neutral">Rapat &amp; Kesibukan</span>
              </div>
              <div className="action-today-body">
                <h3>Rapat QR &amp; Jam Kosong</h3>
                <p>Buka sesi presensi QR, lihat notulensi, dan cari slot jam kosong lintas anggota tim.</p>
              </div>
              <RouteLink href="/workspace/meetings" className="action-today-cta">
                Kelola Rapat QR →
              </RouteLink>
            </article>

            <article className="action-today-card" data-tone="ops">
              <div className="action-today-top">
                <span className="stat-icon-box" data-tone="ops" aria-hidden="true">
                  <NavIcon name="ops" className="action-today-icon" />
                </span>
                <span className="hub-badge hub-badge-neutral">
                  {primaryOrg.stations_total > 0
                    ? `${primaryOrg.stations_ready}/${primaryOrg.stations_total} pos siap`
                    : `${primaryOrg.sub_event_count} sub-event`}
                </span>
              </div>
              <div className="action-today-body">
                <h3>Koordinasi Ops &amp; Asistensi</h3>
                <p>Pantau ruangan/lab, asistensi HMD/BEM-F, sponsor, dan kesiapan operasional unit.</p>
              </div>
              <RouteLink href={`/workspace/${primaryOrg.workspace_id}/ops`} className="action-today-cta">
                Buka Koordinasi Ops →
              </RouteLink>
            </article>

            {canSeeOrgFinance && (
              <article className="action-today-card" data-tone="finance">
                <div className="action-today-top">
                  <span className="stat-icon-box" data-tone="finance" aria-hidden="true">
                    <NavIcon name="finance" className="action-today-icon" />
                  </span>
                  {totalPendingFinance > 0 ? (
                    <span className="hub-badge hub-badge-amber">{totalPendingFinance} kas tertunda</span>
                  ) : (
                    <span className="hub-badge hub-badge-emerald">Saldo terpantau</span>
                  )}
                </div>
                <div className="action-today-body">
                  <h3>Keuangan Unit</h3>
                  <p className="action-today-metric">{rupiah(totalBalance)}</p>
                  <p>Pantau arus kas, komparasi RAB vs realisasi, dan kelengkapan checklist SPJ.</p>
                </div>
                <RouteLink href={`/workspace/${primaryOrg.workspace_id}/finance`} className="action-today-cta">
                  Buka Keuangan →
                </RouteLink>
              </article>
            )}
          </div>
        </section>

        {latestAnnouncement && (
          <section className="announcement-strip-card" data-urgent={needsAck ? "true" : "false"} aria-label="Pengumuman pusat terbaru">
            <div className="announcement-strip-copy">
              <div className="hub-announce-meta-top">
                <span className="hub-kind-tag">{feedKindLabels[latestAnnouncement.kind]}</span>
                {needsAck ? (
                  <span className="hub-badge hub-badge-amber">Perlu konfirmasi</span>
                ) : (
                  <span className="hub-badge hub-badge-emerald">Sudah dikonfirmasi</span>
                )}
                {formatAnnouncementTime(latestAnnouncement.created_at) && (
                  <time className="hub-announce-time" dateTime={latestAnnouncement.created_at}>
                    {formatAnnouncementTime(latestAnnouncement.created_at)}
                  </time>
                )}
              </div>
              <h3>{latestAnnouncement.title}</h3>
              <p className="hub-announce-author">
                Oleh <strong>{latestAnnouncement.author}</strong> · {latestAnnouncement.ack_count} konfirmasi baca
              </p>
            </div>
            <RouteLink href="/workspace/announcements" className="secondary announcement-strip-cta">
              {needsAck ? "Baca & Konfirmasi" : "Buka Pengumuman"}
            </RouteLink>
          </section>
        )}

        <section className="home-section-block" aria-label="Unit utama pimpinan">
          <div className="home-section-head">
            <h2>Unit utama kamu</h2>
          </div>
          <article className="my-unit-hero-card">
            <div className="my-unit-hero-main">
              <div className="unit-pill-row">
                <span className="unit-pill" data-unit={primaryOrg.unit_type ?? "DIVISION"}>
                  {primaryOrg.unit_type ? orgUnitShortLabels[primaryOrg.unit_type] : "Unit"}
                </span>
                {primaryOrg.command_track && primaryOrg.command_track !== "PERSONAL" && (
                  <span className="inherited-pill">{commandTrackShortLabels[primaryOrg.command_track]}</span>
                )}
                <span className="role-label">{positionLabels[primaryOrg.position]}</span>
              </div>
              <RouteLink href={`/workspace/${primaryOrg.workspace_id}`} className="my-unit-title-link">
                {primaryOrg.name}
              </RouteLink>
              <OrgMetrics item={primaryOrg} />
            </div>
            <div className="my-unit-shortcuts">
              <RouteLink href={`/workspace/${primaryOrg.workspace_id}`} className="primary">
                Buka Unit
              </RouteLink>
              <RouteLink href={`/workspace/${primaryOrg.workspace_id}/docs`} className="secondary">
                Dokumen
              </RouteLink>
              <RouteLink href={`/workspace/${primaryOrg.workspace_id}/feed`} className="secondary">
                Feed Unit
              </RouteLink>
              {canAccessRecruitment && (
                <RouteLink href="/workspace/recruitment" className="secondary">
                  Oprec &amp; Penilaian
                </RouteLink>
              )}
            </div>
          </article>
        </section>
      </div>
    );

    const leaderUnitsTab = (
      <div className="home-tab-stack">
        <section className="workspace-tree" aria-label="Daftar unit dan tim">
          <div className="hub-section-header">
            <h2>Unit &amp; sub-divisi yang kamu pimpin</h2>
            <span className="section-count">{orgWorkspaces.length}</span>
          </div>
          {divisionNodes.map((div) => (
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
        <PersonalWorkspaceBlock
          personalWorkspaces={personalWorkspaces}
          showCreateForm={!hasPersonal}
        />
      </div>
    );

    return (
      <main id="konten" className="workspace page-surface" tabIndex={-1}>
        <header className="calm-home-header">
          <div className="calm-home-copy">
            <span className="calm-home-kicker">Meja Pimpinan · ILITS 2028</span>
            <h1>Halo, {firstName}</h1>
            <p className="calm-home-sub">
              {profile?.full_name && <strong>{profile.full_name}</strong>}
              {profile?.full_name ? " · " : ""}
              <span className="role-pill role-pill-subtle">{positionLabels[primaryOrg.position]}</span>
              <span aria-hidden="true"> · </span>
              <span>{primaryOrg.name}</span>
            </p>
          </div>
          <div className="calm-home-cta">
            <RouteLink href={`/workspace/${primaryOrg.workspace_id}`} className="primary">
              Buka Unit Utama →
            </RouteLink>
            <RouteLink
              href={`/workspace/requests?from=${primaryOrg.workspace_id}`}
              className="secondary"
            >
              Buat Request
            </RouteLink>
          </div>
        </header>

        {passwordBanner}

        <QuickStartGuide
          profile="UNIT_LEADER"
          primaryWorkspaceId={primaryOrg.workspace_id}
          primaryWorkspaceName={primaryOrg.name}
          defaultCollapsed
        />

        <HomeTabs
          ariaLabel="Tampilan beranda pimpinan unit"
          tabs={[
            {
              id: "today",
              label: "Ringkasan Hari Ini",
              badge: inboxPending > 0 ? inboxPending : undefined,
              content: leaderTodayTab,
            },
            {
              id: "units",
              label: "Unit & Tim Saya",
              badge: orgWorkspaces.length,
              content: leaderUnitsTab,
            },
          ]}
        />
      </main>
    );
  }

  // =========================================================================
  // PROFIL C — EKSEKUTIF (PO & BPH) — 2 TAB LEGA (MEJA KOMANDO & STRUKTUR)
  // =========================================================================
  const executiveCommandTab = (
    <div className="home-tab-stack">
      <section aria-label="Ringkasan eksekutif lintas workspace" className="overview-strip stagger-children">
        {canSeeOrgFinance && (
          <div className="overview-stat" data-tone="finance">
            <div className="stat-head-row">
              <span className="overview-stat-label">Total saldo organisasi</span>
              <span className="stat-icon-box" aria-hidden="true">
                <NavIcon name="finance" className="action-today-icon" />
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
              <NavIcon name="ops" className="action-today-icon" />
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
              <NavIcon name="timeline" className="action-today-icon" />
            </span>
          </div>
          <strong className="overview-stat-value">{totalPending + inboxPending}</strong>
          {totalPending + inboxPending > 0 ? (
            <span className="overview-stat-pill">
              {totalPendingFinance} kas · {totalPendingProgress} progres · {inboxPending} request
            </span>
          ) : (
            <span className="overview-stat-hint">Semua antrean persetujuan bersih</span>
          )}
        </div>
        <div className="overview-stat" data-tone="docs">
          <div className="stat-head-row">
            <span className="overview-stat-label">Keterisian SDM (Target {effectiveQuota})</span>
            <span className="stat-icon-box" aria-hidden="true">
              <NavIcon name="recruitment" className="action-today-icon" />
            </span>
          </div>
          <strong className="overview-stat-value">
            {totalHeadcountFilled}/{effectiveQuota}
          </strong>
          <span className="overview-stat-hint">
            Internal {internalHeadcount} · Eksternal {externalHeadcount} · {orgWorkspaces.length} unit
          </span>
        </div>
      </section>

      <section aria-label="Sorotan langsung lintas divisi" className="hub-highlight-strip stagger-children">
        <article className="hub-highlight-card hub-highlight-announce" data-urgent={needsAck ? "true" : "false"}>
          <div className="hub-highlight-head">
            <span className="hub-highlight-label">
              <NavIcon name="global-feed" className="action-today-icon" />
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
                Oleh <strong>{latestAnnouncement.author}</strong> ·{" "}
                <span className="hub-tabular">{latestAnnouncement.ack_count} konfirmasi baca</span>
              </p>
            </div>
          ) : (
            <div className="hub-highlight-body">
              <h2 className="hub-highlight-title hub-highlight-empty-title">Belum ada pengumuman pusat</h2>
              <p className="hub-highlight-desc">
                Terbitkan arahan resmi satu pintu untuk seluruh 10 divisi dan 17 sub-divisi.
              </p>
            </div>
          )}
          <div className="hub-highlight-foot">
            <span className="hub-highlight-foot-meta">
              {highlights.global_announcements_count} pengumuman aktif
            </span>
            <RouteLink href="/workspace/announcements" className="hub-highlight-cta">
              {needsAck ? "Buka & konfirmasi →" : "Kelola Pengumuman →"}
            </RouteLink>
          </div>
        </article>

        <article className="hub-highlight-card hub-highlight-requests" data-has-inbox={inboxPending > 0 ? "true" : "false"}>
          <div className="hub-highlight-head">
            <span className="hub-highlight-label">
              <NavIcon name="requests" className="action-today-icon" />
              Antrean Request Lintas Divisi
            </span>
            {inboxPending > 0 ? (
              <span className="hub-badge hub-badge-amber">{inboxPending} menunggu approval</span>
            ) : (
              <span className="hub-badge hub-badge-neutral">Antrean bersih</span>
            )}
          </div>
          <div className="hub-request-kpis hub-request-kpis-3">
            <div className="hub-request-kpi" data-highlight={inboxPending > 0 ? "amber" : undefined}>
              <strong className="hub-request-kpi-value">{inboxPending}</strong>
              <span className="hub-request-kpi-label">Menunggu approval</span>
            </div>
            <div className="hub-request-kpi">
              <strong className="hub-request-kpi-value">{mineActive}</strong>
              <span className="hub-request-kpi-label">Aktif saya</span>
            </div>
            <div className="hub-request-kpi">
              <strong className="hub-request-kpi-value">{orgActive}</strong>
              <span className="hub-request-kpi-label">Aktif se-organisasi</span>
            </div>
          </div>
          <div className="hub-highlight-foot">
            <span className="hub-highlight-foot-meta">Pantau SLA hari kerja &amp; tanda tangan surat</span>
            <RouteLink href="/workspace/requests" className="hub-highlight-cta">
              Buka Request →
            </RouteLink>
          </div>
        </article>
      </section>

      <section className="home-section-block" aria-label="Akses cepat unit pusat dan komando">
        <article className="my-unit-hero-card">
          <div className="my-unit-hero-main">
            <div className="unit-pill-row">
              <span className="unit-pill" data-unit={primaryOrg.unit_type ?? "EXECUTIVE"}>
                {primaryOrg.unit_type ? orgUnitShortLabels[primaryOrg.unit_type] : "Eksekutif"}
              </span>
              <span className="role-label">{positionLabels[primaryOrg.position]}</span>
            </div>
            <RouteLink href={`/workspace/${primaryOrg.workspace_id}`} className="my-unit-title-link">
              {primaryOrg.name}
            </RouteLink>
            <OrgMetrics item={primaryOrg} />
          </div>
          <div className="my-unit-shortcuts">
            <RouteLink href={`/workspace/${primaryOrg.workspace_id}`} className="primary">
              Buka Workspace Pusat
            </RouteLink>
            <RouteLink href="/workspace/meetings" className="secondary">
              Rapat QR
            </RouteLink>
            <RouteLink href="/workspace/timeline" className="secondary">
              Timeline &amp; Milestone
            </RouteLink>
            <RouteLink href="/workspace/reports" className="secondary">
              Laporan Kinerja
            </RouteLink>
            {canAccessRecruitment && (
              <RouteLink href="/workspace/recruitment" className="secondary">
                Oprec &amp; Penilaian
              </RouteLink>
            )}
          </div>
        </article>
      </section>
    </div>
  );

  const executiveStructureTab = (
    <Reveal>
      <div className="workspace-hub-sections">
        <section className="workspace-tree" aria-label="Struktur hierarki workspace organisasi">
          <div className="hub-section-header">
            <h2>Struktur organisasi &amp; pengaturan unit</h2>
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
                      <summary>+ Buat Divisi Baru</summary>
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

        <PersonalWorkspaceBlock
          personalWorkspaces={personalWorkspaces}
          showCreateForm={!hasPersonal}
        />
      </div>
    </Reveal>
  );

  return (
    <main id="konten" className="workspace page-surface" tabIndex={-1}>
      <div className="bezel-shell-dark hub-hero-bezel">
        <header className="hub-hero">
          <div className="hub-hero-main">
            <div className="hub-hero-eyebrow">
              <span className="hub-hero-kicker">
                <span className="hub-hero-dot" data-alert={needsAck || inboxPending > 0 ? "true" : "false"} aria-hidden="true" />
                Meja Komando Pusat · ILITS 2028
              </span>
              <span className="hub-hero-role">
                {positionLabels[primaryOrg.position]}
                {primaryOrg.unit_type ? ` · ${orgUnitShortLabels[primaryOrg.unit_type]}` : ""}
              </span>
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
            <p className="hub-hero-summary">
              Mengawasi {orgWorkspaces.length} unit organisasi &amp; {totalSubEvents} sub-event aktif. Fokus pada keputusan hari ini, atau buka tab Struktur untuk mengelola kabinet.
            </p>
          </div>

          <div className="hub-hero-actions">
            <div className="hub-hero-btn-group">
              <RouteLink href={`/workspace/${primaryOrg.workspace_id}`} className="hub-hero-btn hub-hero-btn-primary">
                <span>Buka {primaryOrg.name}</span>
                <span className="btn-trail-icon" aria-hidden="true">→</span>
              </RouteLink>
              <RouteLink href="/workspace/announcements" className="hub-hero-btn hub-hero-btn-secondary">
                <span>Pengumuman Pusat</span>
                {needsAck && <span className="hub-hero-pill-alert">Baru</span>}
              </RouteLink>
            </div>
          </div>
        </header>
      </div>

      {passwordBanner}

      <QuickStartGuide
        profile="EXECUTIVE"
        primaryWorkspaceId={primaryOrg.workspace_id}
        primaryWorkspaceName={primaryOrg.name}
        defaultCollapsed
      />

      <HomeTabs
        ariaLabel="Tampilan meja komando eksekutif"
        tabs={[
          {
            id: "command",
            label: "Meja Komando Hari Ini",
            badge: inboxPending > 0 ? inboxPending : undefined,
            content: executiveCommandTab,
          },
          {
            id: "structure",
            label: "Struktur Organisasi & Pengaturan",
            badge: orgWorkspaces.length,
            content: executiveStructureTab,
          },
        ]}
      />
    </main>
  );
}
