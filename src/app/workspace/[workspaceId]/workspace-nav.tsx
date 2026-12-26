"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { RailPinButton } from "@/components/command-palette";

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
    default:
      return <svg {...props}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>;
  }
}

export function WorkspaceNav({ workspace, personal, admin }: { workspace: string; personal: boolean; admin: boolean }) {
  const pathname = usePathname();
  const base = `/workspace/${workspace}`;
  const active = pathname?.startsWith(`${base}/events/`) ? "events"
    : pathname === `${base}/finance` ? "finance"
    : pathname === `${base}/docs` ? "docs"
    : pathname === `${base}/feed` ? "feed"
    : pathname === `${base}/ops` ? "ops"
    : pathname === `${base}/copilot` ? "copilot"
    : "home";

  return (
    <nav className="rail-nav" aria-label={personal ? "Workspace personal" : "Workspace organisasi"}>
      {!personal && <>
        <Link href={base} prefetch={false} aria-current={active === "home" ? "page" : undefined}>
          <NavIcon name="home" /><span className="rail-label">Ringkasan</span>
        </Link>
        <Link href={`${base}#sub-event`} prefetch={false} aria-current={active === "events" ? "location" : undefined}>
          <NavIcon name="events" /><span className="rail-label">Sub-event</span>
        </Link>
      </>}
      <Link href={`${base}/finance`} prefetch={false} aria-current={active === "finance" ? "page" : undefined}>
        <NavIcon name="finance" /><span className="rail-label">Keuangan</span>
      </Link>
      {!personal && <>
        <Link href={`${base}/docs`} prefetch={false} aria-current={active === "docs" ? "page" : undefined}>
          <NavIcon name="docs" /><span className="rail-label">Dokumen</span>
        </Link>
        <Link href={`${base}/feed`} prefetch={false} aria-current={active === "feed" ? "page" : undefined}>
          <NavIcon name="feed" /><span className="rail-label">Pengumuman</span>
        </Link>
        <Link href={`${base}/ops`} prefetch={false} aria-current={active === "ops" ? "page" : undefined}>
          <NavIcon name="ops" /><span className="rail-label">Koordinasi</span>
        </Link>
        <Link href={`${base}/copilot`} prefetch={false} aria-current={active === "copilot" ? "page" : undefined}>
          <NavIcon name="copilot" /><span className="rail-label">AI Copilot</span>
        </Link>
      </>}
      {admin && (
        <Link href={`${base}#anggota`} prefetch={false}>
          <NavIcon name="members" /><span className="rail-label">Anggota</span>
        </Link>
      )}
      <RailPinButton />
    </nav>
  );
}
