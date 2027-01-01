import { redirect } from "next/navigation";
import { NavIcon } from "@/components/nav-icons";
import { RouteLink } from "@/components/route-link";
import { commandTrackShortLabels } from "@/modules/access/org-blueprint";
import {
  can,
  canManagePosition,
  manageablePositions,
  orgUnitShortLabels,
  positionLabels,
  type OrganizationPosition,
} from "@/modules/access/policy";
import { requireWorkspace } from "@/modules/access/server";
import { getJakartaCountdown } from "@/modules/event/rundown-utils";
import { feedKindLabels } from "@/modules/feed/types";
import type { NavIconName } from "@/modules/navigation/nav-config";
import { MemberForm, NameForm, RemoveMemberForm, UnitWorkspaceForm } from "../workspace-forms";
import { RosterImportPanel } from "./roster-import";
import { UnitTabs } from "./unit-tabs";

const shortRupiahFormatter = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

function formatShortRupiah(raw: string): string {
  const value = Number(raw);
  if (!Number.isFinite(value)) return "Rp0";
  return shortRupiahFormatter.format(value);
}

interface UnitModuleCard {
  id: string;
  title: string;
  description: string;
  href: string;
  icon: NavIconName;
  tone: "event" | "docs" | "feed" | "ops" | "finance";
  meta?: string;
}

export default async function OrganizationWorkspace({ params, searchParams }: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ open?: string; tab?: string }>;
}) {
  const [{ workspaceId }, query] = await Promise.all([params, searchParams]);
  const { supabase, user, name, membership, context } = await requireWorkspace(workspaceId);
  if (membership.kind === "PERSONAL") redirect(`/workspace/${workspaceId}/finance`);

  const admin = can(membership, workspaceId, "workspace.manage");
  const canFinance = can(membership, workspaceId, "finance.summary");
  const canHandoff = can(membership, workspaceId, "handoff.export");
  const allowedPositions = manageablePositions(membership.position);
  const canOpenParent = Boolean(
    context.parent_workspace_id && context.switcher.some((item) => item.id === context.parent_workspace_id),
  );
  const showChildrenCard = context.can_create_child || context.children.length > 0;
  const isExecutive = context.unit_type === "EXECUTIVE";
  const childUnitType: "DIVISION" | "SUB_DIVISION" = isExecutive ? "DIVISION" : "SUB_DIVISION";

  // Muat ringkasan dan daftar secara paralel dalam satu render atomik agar
  // tidak memicu layout shift atau konflik transisi Suspense saat form mutasi disegarkan.
  const [subEvents, roster, invites, financeSummary, docsList, feedList] = await Promise.all([
    supabase.from("event_sub_events").select("id, name, event_date").eq("workspace_id", workspaceId).order("name"),
    admin ? supabase.rpc("workspace_roster", { p_workspace: workspaceId }) : null,
    admin ? supabase.rpc("workspace_invites_list", { p_workspace: workspaceId }) : null,
    canFinance ? supabase.rpc("finance_summary", { p_workspace: workspaceId }) : null,
    supabase.rpc("docs_list", { p_workspace: workspaceId }),
    supabase.rpc("feed_list", { p_workspace: workspaceId, p_limit: 1 }),
  ]);

  const events = subEvents.data ?? [];
  const eventNames = new Map(events.map((event) => [event.id, event.name]));
  const docsCount = docsList.data?.length ?? 0;
  const latestFeed = (feedList.data ?? [])[0] ?? null;
  const firstEvent = events[0] ?? null;

  // Bangun grid pintasan modul unit sesuai hak akses jabatan (Keuangan tersembunyi untuk STAFF & STAFF_AHLI)
  const moduleCards: UnitModuleCard[] = [
    {
      id: "event-hub",
      title: "Event Hub",
      description: "Rundown, jukjuk per divisi, pos lapangan, mobilisasi, dan playbook darurat Hari-H.",
      href: firstEvent ? `/workspace/${workspaceId}/events/${firstEvent.id}` : `#sub-event`,
      icon: "unit",
      tone: "event",
      meta: `${events.length} sub-event aktif`,
    },
    {
      id: "docs",
      title: "Dokumen Drive/Canva",
      description: "Kumpulan tautan resmi Google Drive, Sheets, desain Canva, dan SOP kerja unit.",
      href: `/workspace/${workspaceId}/docs`,
      icon: "docs",
      tone: "docs",
      meta: docsList.error ? "Explorer" : `${docsCount} tautan terhubung`,
    },
    {
      id: "feed",
      title: "Feed Unit",
      description: "Pengumuman internal unit, catatan progres pos, dan konfirmasi baca anggota.",
      href: `/workspace/${workspaceId}/feed`,
      icon: "feed",
      tone: "feed",
      meta: latestFeed ? feedKindLabels[latestFeed.kind] : "Kanal internal",
    },
    {
      id: "ops",
      title: canHandoff ? "Koordinasi Ops & Estafet" : "Koordinasi Ops",
      description: "Matriks 40 departemen, red zone lab, asistensi HMD/BEM-F, dan progres sponsor.",
      href: `/workspace/${workspaceId}/ops`,
      icon: "ops",
      tone: "ops",
      meta: canHandoff ? "Termasuk Estafet 2029" : "Operasional lapangan",
    },
    ...(canFinance
      ? [
          {
            id: "finance",
            title: "Keuangan",
            description: "Saldo berjalan, komparasi RAB pesimis vs realisasi, pengajuan dana, dan audit SPJ.",
            href: `/workspace/${workspaceId}/finance`,
            icon: "finance" as const,
            tone: "finance" as const,
            meta: financeSummary?.data ? formatShortRupiah(financeSummary.data.balance) : "Buka ledger",
          },
        ]
      : []),
    {
      id: "copilot",
      title: "AI Copilot",
      description: "Asisten tanya-jawab operasional read-only berdasarkan data unit sesuai jabatanmu.",
      href: `/workspace/${workspaceId}/copilot`,
      icon: "copilot",
      tone: "ops",
      meta: "Read-only aman",
    },
  ];

  const primaryCta = firstEvent
    ? { label: "Buka Event Hub →", href: `/workspace/${workspaceId}/events/${firstEvent.id}` }
    : { label: "Lihat Dokumen →", href: `/workspace/${workspaceId}/docs` };

  const overviewContent = (
    <div className="unit-overview-stack">
      <section aria-label="Ringkasan status unit" className="overview-strip stagger-children">
        {canFinance && (
          <RouteLink className="overview-stat" data-tone="finance" href={`/workspace/${workspaceId}/finance`}>
            <div className="stat-head-row">
              <span className="overview-stat-label">Saldo berjalan</span>
              <span className="stat-icon-box" aria-hidden="true">
                <NavIcon name="finance" className="action-today-icon" />
              </span>
            </div>
            <strong className="overview-stat-value">
              {financeSummary?.data ? formatShortRupiah(financeSummary.data.balance) : "—"}
            </strong>
            <span className="overview-stat-hint">Buka keuangan →</span>
          </RouteLink>
        )}
        <a className="overview-stat" data-tone="event" href="#sub-event">
          <div className="stat-head-row">
            <span className="overview-stat-label">Sub-event aktif</span>
            <span className="stat-icon-box" aria-hidden="true">
              <NavIcon name="unit" className="action-today-icon" />
            </span>
          </div>
          <strong className="overview-stat-value">{events.length}</strong>
          <span className="overview-stat-hint">Pilih sub-event di bawah</span>
        </a>
        <RouteLink className="overview-stat" data-tone="docs" href={`/workspace/${workspaceId}/docs`}>
          <div className="stat-head-row">
            <span className="overview-stat-label">Dokumen terhubung</span>
            <span className="stat-icon-box" aria-hidden="true">
              <NavIcon name="docs" className="action-today-icon" />
            </span>
          </div>
          <strong className="overview-stat-value">{docsList.error ? "—" : docsCount}</strong>
          <span className="overview-stat-hint">Buka Explorer →</span>
        </RouteLink>
        <RouteLink className="overview-stat" data-tone="feed" href={`/workspace/${workspaceId}/feed`}>
          <div className="stat-head-row">
            <span className="overview-stat-label">Feed terbaru</span>
            <span className="stat-icon-box" aria-hidden="true">
              <NavIcon name="feed" className="action-today-icon" />
            </span>
          </div>
          <strong className="overview-stat-value overview-stat-title">
            {latestFeed ? latestFeed.title : "Belum ada feed"}
          </strong>
          <span className="overview-stat-pill">
            {latestFeed ? feedKindLabels[latestFeed.kind] : "Buka feed"}
          </span>
        </RouteLink>
      </section>

      <section aria-label="Pintasan modul unit" className="home-section-block">
        <div className="home-section-head">
          <h2>Modul kerja unit</h2>
          <p className="home-section-desc">Pilih modul sesuai kebutuhanmu—setiap kartu menampilkan hanya fitur yang aktif untuk jabatanmu.</p>
        </div>
        <div className="unit-module-grid stagger-children">
          {moduleCards.map((mod) => (
            <RouteLink
              key={mod.id}
              href={mod.href}
              className="unit-module-card"
              data-tone={mod.tone}
            >
              <div className="unit-module-head">
                <span className="stat-icon-box" data-tone={mod.tone} aria-hidden="true">
                  <NavIcon name={mod.icon} className="action-today-icon" />
                </span>
                {mod.meta && <span className="unit-module-meta">{mod.meta}</span>}
              </div>
              <strong className="unit-module-title">{mod.title}</strong>
              <p className="unit-module-desc">{mod.description}</p>
            </RouteLink>
          ))}
        </div>
      </section>

      <section id="sub-event" aria-labelledby="workspace-events" className="team-section workspace-card">
        <div className="section-card-head">
          <h2 id="workspace-events">Sub-event aktif</h2>
          <span className="section-count">{events.length}</span>
        </div>
        {subEvents.error ? (
          <p role="alert" className="error">Sub-event belum dapat dimuat.</p>
        ) : events.length ? (
          <ul className="team-list">
            {events.map((event) => {
              const countdown = event.event_date ? getJakartaCountdown(event.event_date) : null;
              return (
                <li key={event.id} className="sub-event-row">
                  <RouteLink className="workspace-link sub-event-link" href={`/workspace/${workspaceId}/events/${event.id}`}>
                    <span>{event.name}</span>
                    <span className="sub-event-meta" aria-hidden="true">
                      {countdown ? `${countdown.label} · →` : "Buka Event Hub →"}
                    </span>
                  </RouteLink>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="team-muted">
            {membership.position === "STAFF" ? "Belum ada sub-event yang ditugaskan." : "Belum ada sub-event."}
          </p>
        )}
        {admin && (
          <details className="team-panel">
            <summary>Tambah sub-event</summary>
            <NameForm workspace={workspaceId} />
          </details>
        )}
      </section>

      {showChildrenCard && (
        <section id="unit-kerja" aria-labelledby="workspace-children" className="team-section workspace-card unit-children-card">
          <div className="section-card-head">
            <h2 id="workspace-children">{isExecutive ? "Divisi" : "Sub-Divisi"}</h2>
            <span className="section-count">{context.children.length}</span>
          </div>
          {context.children.length > 0 ? (
            <ul className="unit-children-list stagger-children">
              {context.children.map((child) => {
                const pendingCount = (child.can_access_finance ? child.pending_finance_count : 0) + child.pending_progress_count;
                return (
                  <li key={child.id} className="unit-child-item cv-auto" data-unit={child.unit_type}>
                    <div className="unit-child-head">
                      <div className="unit-child-title-wrap">
                        <span className="unit-pill" data-unit={child.unit_type}>
                          {orgUnitShortLabels[child.unit_type]}
                        </span>
                        <RouteLink className="workspace-link unit-child-link" href={`/workspace/${child.id}`}>
                          {child.name}
                        </RouteLink>
                      </div>
                      {pendingCount > 0 && (
                        <span className="overview-stat-pill">{pendingCount} tertunda</span>
                      )}
                    </div>
                    <div className="unit-child-meta">
                      <span>{child.member_count} anggota</span>
                      <span>{child.sub_event_count} sub-event</span>
                      {isExecutive && child.child_count > 0 && (
                        <span>{child.child_count} sub-divisi</span>
                      )}
                      <span>Progres {child.tasks_avg_progress}%</span>
                      {child.can_access_finance && child.balance !== null && (
                        <strong className="unit-metric-balance">{formatShortRupiah(child.balance)}</strong>
                      )}
                    </div>
                    <div className="mini-progress" aria-hidden="true">
                      <div
                        className="mini-progress-fill"
                        data-complete={child.tasks_avg_progress >= 100 ? "true" : "false"}
                        style={{ width: `${Math.max(0, Math.min(100, child.tasks_avg_progress))}%` }}
                      />
                    </div>
                    <div className="unit-child-actions">
                      <RouteLink className="secondary unit-open-btn" href={`/workspace/${child.id}`}>
                        Buka unit →
                      </RouteLink>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="team-muted">
              {isExecutive
                ? "Belum ada workspace Divisi di bawah Pusat Eksekutif ini."
                : "Belum ada workspace Sub-Divisi di bawah Divisi ini."}
            </p>
          )}
          {context.can_create_child && (
            <details className="team-panel">
              <summary>{isExecutive ? "Tambah divisi" : "Tambah sub-divisi"}</summary>
              <UnitWorkspaceForm parentWorkspace={workspaceId} unitType={childUnitType} />
            </details>
          )}
        </section>
      )}
    </div>
  );

  const membersContent = admin ? (
    <section id="anggota" aria-labelledby="workspace-members" className="team-section workspace-card">
      <div className="section-card-head">
        <h2 id="workspace-members">Anggota &amp; Roster Unit</h2>
        <span className="section-count">{roster?.data?.length ?? 0}</span>
      </div>
      {context.unit_type !== "EXECUTIVE" && (
        <p className="team-muted roster-supervision-hint">
          PO &amp; BPH pada workspace induk otomatis memiliki akses pengawasan di unit ini.
        </p>
      )}
      {roster?.error && <p role="alert" className="error">Daftar anggota belum dapat dimuat.</p>}
      <ul className="team-list">
        {roster?.data?.map((member) => {
          const canManageMember = canManagePosition(membership.position, member.position as OrganizationPosition);
          return (
            <li key={member.id} className="team-member cv-auto">
              <div className="team-row">
                <div>
                  <strong>{member.full_name || member.email || "Akun tanpa email"}</strong>
                  {member.id === user.id && <span className="self-tag">Kamu</span>}
                  {member.full_name && member.email && (
                    <p className="member-email-sub">{member.email}</p>
                  )}
                  {!member.verified && <p className="error">Email ITS belum terverifikasi</p>}
                </div>
                <div className="team-assignment">
                  <span className="role-pill role-pill-subtle">{positionLabels[member.position]}</span>
                  {member.position === "STAFF" && (
                    <p>{member.sub_event_id ? eventNames.get(member.sub_event_id) : "Belum ditugaskan"}</p>
                  )}
                </div>
              </div>
              {canManageMember && (
                <details>
                  <summary>Kelola akses</summary>
                  <MemberForm
                    key={`${member.id}:${member.position}:${member.sub_event_id}`}
                    workspace={workspaceId}
                    events={events}
                    member={member}
                    allowedPositions={allowedPositions}
                  />
                  <details className="team-revoke">
                    <summary>Cabut akses</summary>
                    <RemoveMemberForm workspace={workspaceId} member={member.id} />
                  </details>
                </details>
              )}
            </li>
          );
        })}
      </ul>
      <details className="team-panel" open={query.open === "invite"}>
        <summary>Tambah anggota</summary>
        <p className="team-muted">
          Untuk menambahkan satu akun ITS yang sudah pernah login. Jika ingin mengundang banyak panitia sekaligus, gunakan Import CSV / Pre-Approved Roster di bawah.
        </p>
        <MemberForm workspace={workspaceId} events={events} allowedPositions={allowedPositions} />
      </details>
      <RosterImportPanel
        workspaceId={workspaceId}
        events={events}
        initialInvites={invites?.data ?? []}
        actorPosition={membership.position}
      />
    </section>
  ) : null;

  const initialTab = query.tab === "anggota" || query.open === "invite" ? "anggota" : "ringkasan";

  return (
    <main id="konten" className="team page-surface" tabIndex={-1}>
      <header className="team-header page-heading unit-hero-header">
        <div className="unit-hero-copy">
          <nav className="workspace-breadcrumb" aria-label="Navigasi hierarki workspace">
            <RouteLink className="workspace-link" href="/workspace">← Beranda</RouteLink>
            {context.parent_workspace_id && context.parent_name && (
              <>
                <span className="breadcrumb-sep" aria-hidden="true">/</span>
                {canOpenParent ? (
                  <RouteLink className="workspace-link" href={`/workspace/${context.parent_workspace_id}`}>
                    {context.parent_name}
                  </RouteLink>
                ) : (
                  <span className="breadcrumb-parent-label">Induk: {context.parent_name}</span>
                )}
              </>
            )}
          </nav>
          <div className="heading-title-row">
            <h1>{name}</h1>
            {context.unit_type && (
              <span className="unit-pill" data-unit={context.unit_type}>
                {orgUnitShortLabels[context.unit_type]}
              </span>
            )}
            {context.command_track && context.command_track !== "PERSONAL" && (
              <span className="inherited-pill">{commandTrackShortLabels[context.command_track]}</span>
            )}
            <span className="role-pill">{positionLabels[membership.position]}</span>
            {context.inherited && (
              <span className="inherited-pill">Akses pengawasan</span>
            )}
          </div>
        </div>
        <div className="unit-hero-cta-wrap">
          <RouteLink href={primaryCta.href} className="primary unit-hero-cta">
            {primaryCta.label}
          </RouteLink>
        </div>
      </header>

      {admin ? (
        <UnitTabs
          initialTab={initialTab}
          memberCount={roster?.data?.length ?? 0}
          overviewContent={overviewContent}
          membersContent={membersContent}
        />
      ) : (
        overviewContent
      )}
    </main>
  );
}
