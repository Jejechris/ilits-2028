import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { can, positionLabels } from "@/modules/access/policy";
import { requireWorkspace } from "@/modules/access/server";
import { feedKindLabels } from "@/modules/feed/types";
import { MemberForm, NameForm, RemoveMemberForm } from "../workspace-forms";

function formatShortRupiah(raw: string): string {
  const value = Number(raw);
  if (!Number.isFinite(value)) return "Rp0";
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}

function OverviewStripSkeleton({ subEventCount }: { subEventCount: number }) {
  return (
    <section aria-label="Ringkasan operasional" className="overview-strip">
      <div className="overview-stat overview-stat-skeleton" aria-hidden="true">
        <span className="overview-stat-label">Saldo berjalan</span>
        <span className="skeleton-bar skeleton-bar-lg" />
        <span className="skeleton-bar skeleton-bar-sm" />
      </div>
      <a className="overview-stat" href="#sub-event">
        <span className="overview-stat-label">Sub-event aktif</span>
        <strong className="overview-stat-value">{subEventCount}</strong>
        <span className="overview-stat-hint">Lihat daftar</span>
      </a>
      <div className="overview-stat overview-stat-skeleton" aria-hidden="true">
        <span className="overview-stat-label">Dokumen terhubung</span>
        <span className="skeleton-bar skeleton-bar-md" />
        <span className="skeleton-bar skeleton-bar-sm" />
      </div>
      <div className="overview-stat overview-stat-skeleton" aria-hidden="true">
        <span className="overview-stat-label">Pengumuman terbaru</span>
        <span className="skeleton-bar skeleton-bar-md" />
        <span className="skeleton-bar skeleton-bar-sm" />
      </div>
    </section>
  );
}

async function OverviewStrip({
  workspaceId,
  subEventCount,
}: {
  workspaceId: string;
  subEventCount: number;
}) {
  const { supabase } = await requireWorkspace(workspaceId);
  const [financeSummary, docsList, feedList] = await Promise.all([
    supabase.rpc("finance_summary", { p_workspace: workspaceId }),
    supabase.rpc("docs_list", { p_workspace: workspaceId }),
    supabase.rpc("feed_list", { p_workspace: workspaceId, p_limit: 1 }),
  ]);

  const docsCount = docsList.data?.length ?? 0;
  const latestFeed = (feedList.data ?? [])[0] ?? null;

  return (
    <section aria-label="Ringkasan operasional" className="overview-strip">
      <Link className="overview-stat" href={`/workspace/${workspaceId}/finance`}>
        <div className="stat-head-row">
          <span className="overview-stat-label">Saldo berjalan</span>
          <span className="stat-icon-box" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" /><path d="M16 12h.01M3 10h18" /></svg>
          </span>
        </div>
        <strong className="overview-stat-value">
          {financeSummary.data ? formatShortRupiah(financeSummary.data.balance) : "—"}
        </strong>
        <span className="overview-stat-hint">Buka keuangan ↗</span>
      </Link>
      <a className="overview-stat" href="#sub-event">
        <div className="stat-head-row">
          <span className="overview-stat-label">Sub-event aktif</span>
          <span className="stat-icon-box" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>
          </span>
        </div>
        <strong className="overview-stat-value">{subEventCount}</strong>
        <span className="overview-stat-hint">Lihat daftar</span>
      </a>
      <Link className="overview-stat" href={`/workspace/${workspaceId}/docs`}>
        <div className="stat-head-row">
          <span className="overview-stat-label">Dokumen terhubung</span>
          <span className="stat-icon-box" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" /></svg>
          </span>
        </div>
        <strong className="overview-stat-value">{docsList.error ? "—" : docsCount}</strong>
        <span className="overview-stat-hint">Buka Explorer ↗</span>
      </Link>
      <Link className="overview-stat" href={`/workspace/${workspaceId}/feed`}>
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
      </Link>
    </section>
  );
}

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
    <main id="konten" className="team page-surface" tabIndex={-1}>
      <header className="team-header page-heading">
        <Link className="workspace-link" href="/workspace">← Semua workspace</Link>
        <div className="heading-title-row">
          <h1>{name}</h1>
          <span className="role-pill">{positionLabels[membership.position]}</span>
        </div>
      </header>

      <Suspense fallback={<OverviewStripSkeleton subEventCount={events.length} />}>
        <OverviewStrip workspaceId={workspaceId} subEventCount={events.length} />
      </Suspense>

      <div className="quick-links-row" role="group" aria-label="Aksi cepat modul">
        <Link className="secondary" href={`/workspace/${workspaceId}/docs`}>Dokumen &amp; Sheets</Link>
        <Link className="primary" href={`/workspace/${workspaceId}/feed`}>Pengumuman</Link>
        <Link className="secondary" href={`/workspace/${workspaceId}/copilot`}>Tanya AI Copilot</Link>
      </div>

      <div className={admin ? "workspace-columns" : "workspace-columns workspace-columns-single"}>
        <section id="sub-event" aria-labelledby="workspace-events" className="team-section workspace-card">
          <div className="section-card-head">
            <h2 id="workspace-events">Sub-event</h2>
            <span className="section-count">{events.length}</span>
          </div>
          {subEvents.error ? <p role="alert" className="error">Sub-event belum dapat dimuat.</p> :
            events.length ? (
              <ul className="team-list">
                {events.map((event) => (
                  <li key={event.id} className="sub-event-row">
                    <Link className="workspace-link sub-event-link" href={`/workspace/${workspaceId}/events/${event.id}`}>
                      {event.name}<span aria-hidden="true">↗</span>
                    </Link>
                  </li>
                ))}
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
                      <span className="role-pill role-pill-subtle">{positionLabels[member.position]}</span>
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
      </div>
    </main>
  );
}
