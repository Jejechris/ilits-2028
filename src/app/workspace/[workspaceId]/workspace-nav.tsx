"use client";

import { usePathname } from "next/navigation";
import { RailPinButton } from "@/components/command-palette";
import { RouteLink } from "@/components/route-link";

function NavIcon({ name }: { name: string }) {
  const props = {
    className: "rail-icon",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.85,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  switch (name) {
    case "home":
      return <svg {...props}><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>;
    case "events":
      return <svg {...props}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>;
    case "finance":
      return <svg {...props}><path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" /><path d="M16 12h.01M3 10h18" /></svg>;
    case "docs":
      return <svg {...props}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" /></svg>;
    case "feed":
      return <svg {...props}><path d="m3 11 18-5v12L3 13v-2Z" /><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" /></svg>;
    case "ops":
      return <svg {...props}><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" /><rect x="9" y="3" width="6" height="4" rx="1" /><path d="m9 14 2 2 4-4" /></svg>;
    case "copilot":
      return <svg {...props}><path d="m12 3 1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3Z" /></svg>;
    case "requests":
      return <svg {...props}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /><path d="M8 9h8M8 13h5" /></svg>;
    case "global-feed":
      return <svg {...props}><path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" /><path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.4" /><circle cx="12" cy="12" r="2" /><path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.4" /><path d="M19.1 4.9C23 8.8 23 15.2 19.1 19.1" /></svg>;
    case "meetings":
      return <svg {...props}><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h2" /></svg>;
    case "timeline":
      return <svg {...props}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /><path d="M12 3v2M21 12h-2M12 19v2M5 12H3" /></svg>;
    case "reports":
      return <svg {...props}><path d="M3 3v18h18" /><rect x="7" y="12" width="3" height="6" rx=".75" /><rect x="12" y="8" width="3" height="10" rx=".75" /><rect x="17" y="5" width="3" height="13" rx=".75" /></svg>;
    case "recruitment":
      return <svg {...props}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="m16 11 2 2 4-4" /></svg>;
    default:
      return <svg {...props}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>;
  }
}

export function WorkspaceNav({ workspace, personal, admin, finance, recruitment = false }: {
  workspace: string;
  personal: boolean;
  admin: boolean;
  finance: boolean;
  recruitment?: boolean;
}) {
  const pathname = usePathname();
  const base = `/workspace/${workspace}`;
  const active = pathname?.startsWith(`${base}/events/`) ? "events"
    : pathname === `${base}/finance` ? "finance"
    : pathname === `${base}/docs` ? "docs"
    : pathname === `${base}/feed` ? "feed"
    : pathname === `${base}/ops` ? "ops"
    : pathname === `${base}/copilot` ? "copilot"
    : "home";
  const isRequests = pathname === "/workspace/requests" || Boolean(pathname?.startsWith("/workspace/requests/"));
  const isAnnouncements = pathname === "/workspace/announcements" || Boolean(pathname?.startsWith("/workspace/announcements/"));
  const isMeetings = pathname === "/workspace/meetings" || Boolean(pathname?.startsWith("/workspace/meetings/"));
  const isTimeline = pathname === "/workspace/timeline" || Boolean(pathname?.startsWith("/workspace/timeline/"));
  const isReports = pathname === "/workspace/reports" || Boolean(pathname?.startsWith("/workspace/reports/"));
  const isRecruitment = pathname === "/workspace/recruitment" || Boolean(pathname?.startsWith("/workspace/recruitment/"));

  return (
    <div className="rail-nav-stack">
      <nav className="rail-nav" aria-label={personal ? "Workspace personal" : "Workspace organisasi"}>
        {!personal && <>
          <RouteLink href={base} aria-current={active === "home" ? "page" : undefined}>
            <NavIcon name="home" /><span className="rail-label">Ringkasan</span>
          </RouteLink>
          <RouteLink href={`${base}#sub-event`} aria-current={active === "events" ? "location" : undefined}>
            <NavIcon name="events" /><span className="rail-label">Sub-event</span>
          </RouteLink>
        </>}
        {finance && (
          <RouteLink href={`${base}/finance`} aria-current={active === "finance" ? "page" : undefined}>
            <NavIcon name="finance" /><span className="rail-label">Keuangan</span>
          </RouteLink>
        )}
        {!personal && <>
          <RouteLink href={`${base}/docs`} aria-current={active === "docs" ? "page" : undefined}>
            <NavIcon name="docs" /><span className="rail-label">Dokumen</span>
          </RouteLink>
          <RouteLink href={`${base}/feed`} aria-current={active === "feed" ? "page" : undefined}>
            <NavIcon name="feed" /><span className="rail-label">Pengumuman</span>
          </RouteLink>
          <RouteLink href={`${base}/ops`} aria-current={active === "ops" ? "page" : undefined}>
            <NavIcon name="ops" /><span className="rail-label">Koordinasi</span>
          </RouteLink>
          <RouteLink href={`${base}/copilot`} aria-current={active === "copilot" ? "page" : undefined}>
            <NavIcon name="copilot" /><span className="rail-label">AI Copilot</span>
          </RouteLink>
        </>}
        {admin && (
          <RouteLink href={`${base}#anggota`}>
            <NavIcon name="members" /><span className="rail-label">Anggota</span>
          </RouteLink>
        )}
      </nav>

      {/* Grup lintas-divisi terpisah agar selector navigasi unit tetap terisolasi dan stabil saat hover */}
      <div className="rail-nav-divider" aria-hidden="true" />
      <nav className="rail-nav rail-nav-global" aria-label="Menu lintas divisi">
        <RouteLink
          href={personal ? "/workspace/requests" : `/workspace/requests?from=${workspace}`}
          aria-current={isRequests ? "page" : undefined}
        >
          <NavIcon name="requests" /><span className="rail-label">Request Divisi</span>
        </RouteLink>
        <RouteLink
          href="/workspace/announcements"
          aria-current={isAnnouncements ? "page" : undefined}
        >
          <NavIcon name="global-feed" /><span className="rail-label">Pengumuman Pusat</span>
        </RouteLink>
        <RouteLink
          href="/workspace/meetings"
          aria-current={isMeetings ? "page" : undefined}
        >
          <NavIcon name="meetings" /><span className="rail-label">Rapat QR</span>
        </RouteLink>
        <RouteLink
          href="/workspace/timeline"
          aria-current={isTimeline ? "page" : undefined}
        >
          <NavIcon name="timeline" /><span className="rail-label">Timeline &amp; Radar</span>
        </RouteLink>
        <RouteLink
          href="/workspace/reports"
          aria-current={isReports ? "page" : undefined}
        >
          <NavIcon name="reports" /><span className="rail-label">Laporan Kinerja</span>
        </RouteLink>
        {recruitment && (
          <RouteLink
            href="/workspace/recruitment"
            aria-current={isRecruitment ? "page" : undefined}
          >
            <NavIcon name="recruitment" /><span className="rail-label">Oprec &amp; Penilaian</span>
          </RouteLink>
        )}
        <RailPinButton />
      </nav>
    </div>
  );
}
