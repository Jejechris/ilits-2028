"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function WorkspaceNav({ workspace, personal, admin }: { workspace: string; personal: boolean; admin: boolean }) {
  const pathname = usePathname();
  const base = `/workspace/${workspace}`;
  const active = pathname?.startsWith(`${base}/events/`) ? "events"
    : pathname === `${base}/finance` ? "finance"
    : pathname === `${base}/docs` ? "docs"
    : pathname === `${base}/feed` ? "feed"
    : pathname === `${base}/copilot` ? "copilot"
    : "home";

  return (
    <nav className="rail-nav" aria-label={personal ? "Workspace personal" : "Workspace organisasi"}>
      {!personal && <>
        <Link href={base} aria-current={active === "home" ? "page" : undefined}>Ringkasan</Link>
        <Link href={`${base}#sub-event`} aria-current={active === "events" ? "location" : undefined}>Sub-event</Link>
      </>}
      <Link href={`${base}/finance`} aria-current={active === "finance" ? "page" : undefined}>Keuangan</Link>
      {!personal && <>
        <Link href={`${base}/docs`} aria-current={active === "docs" ? "page" : undefined}>Dokumen</Link>
        <Link href={`${base}/feed`} aria-current={active === "feed" ? "page" : undefined}>Pengumuman</Link>
        <Link href={`${base}/copilot`} aria-current={active === "copilot" ? "page" : undefined}>AI Copilot</Link>
      </>}
      {admin && <Link href={`${base}#anggota`}>Anggota</Link>}
    </nav>
  );
}
