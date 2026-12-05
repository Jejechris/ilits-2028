"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function WorkspaceNav({ workspace, personal, admin }: { workspace: string; personal: boolean; admin: boolean }) {
  const pathname = usePathname();
  const base = `/workspace/${workspace}`;
  const active = pathname?.startsWith(`${base}/events/`) ? "events"
    : pathname === `${base}/finance` ? "finance" : "home";

  return (
    <nav className="rail-nav" aria-label={personal ? "Workspace personal" : "Workspace organisasi"}>
      {!personal && <>
        <Link href={base} aria-current={active === "home" ? "page" : undefined}>Ringkasan</Link>
        <Link href={`${base}#sub-event`} aria-current={active === "events" ? "location" : undefined}>Sub-event</Link>
      </>}
      <Link href={`${base}/finance`} aria-current={active === "finance" ? "page" : undefined}>Keuangan</Link>
      {admin && <Link href={`${base}#anggota`}>Anggota</Link>}
    </nav>
  );
}
