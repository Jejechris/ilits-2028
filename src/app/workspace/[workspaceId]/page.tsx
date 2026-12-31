import { RouteLink } from "@/components/route-link";
import { redirect } from "next/navigation";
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
import { MemberForm, NameForm, RemoveMemberForm, UnitWorkspaceForm } from "../workspace-forms";
import { RosterImportPanel } from "./roster-import";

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

export default async function OrganizationWorkspace({ params, searchParams }: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ open?: string }>;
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

  return (
    <main id="konten" className="team page-surface" tabIndex={-1}>
      <header className="team-header page-heading">
        <nav className="workspace-breadcrumb" aria-label="Navigasi hierarki workspace">
          <RouteLink className="workspace-link" href="/workspace">← Semua workspace</RouteLink>
          {context.parent_workspace_id && context.parent_name && (
            <>
              <span className="breadcrumb-sep" aria-hidden="true">/</span>
              {canOpenParent ? (
                <RouteLink className="workspace-link" href={`/workspace/${context.parent_workspace_id}`}>
                  ← {context.parent_name}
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
          <span className="role-pill">{positionLabels[membership.position]}</span>
          {context.inherited && (
            <span className="inherited-pill">Akses pengawasan</span>
          )}
        </div>
      </header>

      <section aria-label="Ringkasan operasional" className="overview-strip stagger-children">
        {canFinance && (
          <RouteLink className="overview-stat" data-tone="finance" href={`/workspace/${workspaceId}/finance`}>
            <div className="stat-head-row">
              <span className="overview-stat-label">Saldo berjalan</span>
              <span className="stat-icon-box" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" /><path d="M16 12h.01M3 10h18" /></svg>
              </span>
            </div>
            <strong className="overview-stat-value">
              {financeSummary?.data ? formatShortRupiah(financeSummary.data.balance) : "—"}
            </strong>
            <span className="overview-stat-hint">Buka keuangan ↗</span>
          </RouteLink>
        )}
        <a className="overview-stat" data-tone="event" href="#sub-event">
          <div className="stat-head-row">
            <span className="overview-stat-label">Sub-event aktif</span>
            <span className="stat-icon-box" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>
            </span>
          </div>
          <strong className="overview-stat-value">{events.length}</strong>
          <span className="overview-stat-hint">Lihat daftar</span>
        </a>
        <RouteLink className="overview-stat" data-tone="docs" href={`/workspace/${workspaceId}/docs`}>
          <div className="stat-head-row">
            <span className="overview-stat-label">Dokumen terhubung</span>
            <span className="stat-icon-box" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" /></svg>
            </span>
          </div>
          <strong className="overview-stat-value">{docsList.error ? "—" : docsCount}</strong>
          <span className="overview-stat-hint">Buka Explorer ↗</span>
        </RouteLink>
        <RouteLink className="overview-stat" data-tone="feed" href={`/workspace/${workspaceId}/feed`}>
          <div className="stat-head-row">
            <span className="overview-stat-label">Pengumuman terbaru</span>
            <span className="stat-icon-box" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round"><path d="m3 11 18-5v12L3 13v-2Z" /><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" /></svg>
            </span>
          </div>
          <strong className="overview-stat-value overview-stat-title">
            {latestFeed ? latestFeed.title : "Buka feed ↗"}
          </strong>
          <span className="overview-stat-pill">
            {latestFeed ? feedKindLabels[latestFeed.kind] : "Kosong"}
          </span>
        </RouteLink>
      </section>

      <div className="quick-links-row" role="group" aria-label="Aksi cepat modul">
        <RouteLink className="secondary" href={`/workspace/${workspaceId}/ops`}>
          {canHandoff ? "Koordinasi & Estafet" : "Koordinasi"}
        </RouteLink>
        <RouteLink className="secondary" href={`/workspace/${workspaceId}/copilot`}>AI Copilot</RouteLink>
      </div>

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
                        Buka unit ↗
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

      <div className={admin ? "workspace-columns" : "workspace-columns workspace-columns-single"}>
        <section id="sub-event" aria-labelledby="workspace-events" className="team-section workspace-card">
          <div className="section-card-head">
            <h2 id="workspace-events">Sub-event</h2>
            <span className="section-count">{events.length}</span>
          </div>
          {subEvents.error ? <p role="alert" className="error">Sub-event belum dapat dimuat.</p> :
            events.length ? (
              <ul className="team-list">
                {events.map((event) => {
                  const countdown = event.event_date ? getJakartaCountdown(event.event_date) : null;
                  return (
                    <li key={event.id} className="sub-event-row">
                      <RouteLink className="workspace-link sub-event-link" href={`/workspace/${workspaceId}/events/${event.id}`}>
                        <span>{event.name}</span>
                        <span className="sub-event-meta" aria-hidden="true">
                          {countdown ? `${countdown.label} · ↗` : "↗"}
                        </span>
                      </RouteLink>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="team-muted">{membership.position === "STAFF" ? "Belum ada sub-event yang ditugaskan." : "Belum ada sub-event."}</p>}
          {admin && <details className="team-panel"><summary>Tambah sub-event</summary><NameForm workspace={workspaceId} /></details>}
        </section>

        {admin && (
          <section id="anggota" aria-labelledby="workspace-members" className="team-section workspace-card">
            <div className="section-card-head">
              <h2 id="workspace-members">Anggota</h2>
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
                        {member.position === "STAFF" && <p>{member.sub_event_id ? eventNames.get(member.sub_event_id) : "Belum ditugaskan"}</p>}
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
              <p className="team-muted">Untuk menambahkan satu akun ITS yang sudah pernah login. Jika belum pernah login atau ingin menambah banyak panitia sekaligus, gunakan Import CSV / Pre-Approved Roster di bawah.</p>
              <MemberForm workspace={workspaceId} events={events} allowedPositions={allowedPositions} />
            </details>
            <RosterImportPanel
              workspaceId={workspaceId}
              events={events}
              initialInvites={invites?.data ?? []}
              actorPosition={membership.position}
            />
          </section>
        )}
      </div>
    </main>
  );
}
