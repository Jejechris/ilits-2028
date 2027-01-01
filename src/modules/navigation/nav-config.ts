import type { Position } from "../access/policy";

/** Ikon navigasi terpadu untuk sidebar desktop, bottom bar mobile, dan bottom sheet. */
export type NavIconName =
  | "home"
  | "unit"
  | "docs"
  | "feed"
  | "copilot"
  | "global-feed"
  | "meetings"
  | "requests"
  | "ops"
  | "timeline"
  | "reports"
  | "finance"
  | "recruitment"
  | "menu";

export type NavGroupId = "utama" | "kerja_unit" | "koordinasi" | "komando";

export interface NavItem {
  id: string;
  label: string;
  href: string;
  icon: NavIconName;
  matchPrefix?: string;
  exact?: boolean;
}

export interface NavGroup {
  id: NavGroupId;
  label: string;
  items: NavItem[];
}

export interface MobileNavSlot {
  id: "home" | "meetings" | "requests" | "unit" | "menu";
  label: string;
  icon: NavIconName;
  href?: string;
  isSheetTrigger?: boolean;
}

/** Profil tampilan Beranda (/workspace) berbasis jabatan panitia. */
export type HomeProfile = "STAFF" | "UNIT_LEADER" | "EXECUTIVE";

const RESERVED_WORKSPACE_SEGMENTS = new Set([
  "announcements",
  "requests",
  "meetings",
  "timeline",
  "reports",
  "recruitment",
]);

export const POSITION_RANK: Record<Position, number> = {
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

/**
 * Menentukan profil Beranda Action-First dari daftar jabatan organisasi user.
 * - PO / BPH -> EXECUTIVE (Meja Komando + Tab Struktur)
 * - KADIV / WAKADIV / KASUBDIV / WAKASUBDIV -> UNIT_LEADER (Prioritas Pimpinan + Tab Unit)
 * - STAFF_AHLI / STAFF / lainnya -> STAFF (Fokus Eksekusi Harian tanpa kebisingan)
 */
export function resolveHomeProfile(positions: ReadonlyArray<Position>): HomeProfile {
  if (positions.some((p) => p === "PO" || p === "BPH")) {
    return "EXECUTIVE";
  }
  if (
    positions.some(
      (p) => p === "KADIV" || p === "WAKADIV" || p === "KASUBDIV" || p === "WAKASUBDIV",
    )
  ) {
    return "UNIT_LEADER";
  }
  return "STAFF";
}

/** Memilih unit organisasi utama panitia (prioritas keanggotaan langsung, lalu jabatan tertinggi). */
export function pickPrimaryWorkspace<
  T extends { inherited: boolean; position: Position; name: string },
>(items: ReadonlyArray<T>): T | null {
  if (items.length === 0) return null;
  return (
    [...items].sort((a, b) => {
      if (a.inherited !== b.inherited) return a.inherited ? 1 : -1;
      const rankDiff = POSITION_RANK[a.position] - POSITION_RANK[b.position];
      if (rankDiff !== 0) return rankDiff;
      return a.name.localeCompare(b.name, "id");
    })[0] ?? null
  );
}

/** Mengekstrak UUID unit aktif dari pathname `/workspace/[workspaceId]/...`. */
export function extractWorkspaceIdFromPath(pathname: string | null | undefined): string | null {
  if (!pathname) return null;
  const match = pathname.match(/^\/workspace\/([^/]+)/);
  const segment = match?.[1] ?? null;
  if (!segment || RESERVED_WORKSPACE_SEGMENTS.has(segment)) return null;
  return segment;
}

export interface BuildNavGroupsParams {
  workspaceId: string | null;
  personal?: boolean;
  canFinance: boolean;
  canRecruitment: boolean;
}

/**
 * Menyusun kelompok navigasi terpadu (4 mental model: Utama, Kerja Unit, Koordinasi, Komando)
 * dengan penegakan RBAC visual ketat:
 * - `Keuangan` hanya muncul jika `canFinance === true` (diblokir untuk STAFF & STAFF_AHLI).
 * - `Oprec & Penilaian` hanya muncul jika `!personal && canRecruitment === true` (diblokir untuk STAFF).
 */
export function buildUnifiedNavGroups(params: BuildNavGroupsParams): NavGroup[] {
  const { workspaceId, personal = false, canFinance, canRecruitment } = params;
  const base = workspaceId ? `/workspace/${workspaceId}` : null;

  const utamaItems: NavItem[] = [
    {
      id: "home",
      label: "Beranda",
      href: "/workspace",
      icon: "home",
      exact: true,
    },
    ...(base && !personal
      ? [
          {
            id: "unit-overview",
            label: "Ringkasan Unit",
            href: base,
            icon: "unit" as const,
            exact: true,
          },
        ]
      : []),
  ];

  const kerjaUnitItems: NavItem[] =
    base && !personal
      ? [
          {
            id: "docs",
            label: "Dokumen",
            href: `${base}/docs`,
            icon: "docs",
            matchPrefix: `${base}/docs`,
          },
          {
            id: "feed",
            label: "Feed Unit",
            href: `${base}/feed`,
            icon: "feed",
            matchPrefix: `${base}/feed`,
          },
          {
            id: "copilot",
            label: "AI Copilot",
            href: `${base}/copilot`,
            icon: "copilot",
            matchPrefix: `${base}/copilot`,
          },
        ]
      : [];

  const koordinasiItems: NavItem[] = [
    {
      id: "announcements",
      label: "Pengumuman",
      href: "/workspace/announcements",
      icon: "global-feed",
      matchPrefix: "/workspace/announcements",
    },
    {
      id: "meetings",
      label: "Rapat QR",
      href: "/workspace/meetings",
      icon: "meetings",
      matchPrefix: "/workspace/meetings",
    },
    {
      id: "requests",
      label: "Request",
      href: base && !personal ? `/workspace/requests?from=${workspaceId}` : "/workspace/requests",
      icon: "requests",
      matchPrefix: "/workspace/requests",
    },
  ];

  const komandoItems: NavItem[] = [
    ...(base && !personal
      ? [
          {
            id: "ops",
            label: "Koordinasi Ops",
            href: `${base}/ops`,
            icon: "ops" as const,
            matchPrefix: `${base}/ops`,
          },
        ]
      : []),
    {
      id: "timeline",
      label: "Timeline",
      href: "/workspace/timeline",
      icon: "timeline",
      matchPrefix: "/workspace/timeline",
    },
    {
      id: "reports",
      label: "Laporan",
      href: "/workspace/reports",
      icon: "reports",
      matchPrefix: "/workspace/reports",
    },
    ...(base && canFinance
      ? [
          {
            id: "finance",
            label: "Keuangan",
            href: `${base}/finance`,
            icon: "finance" as const,
            matchPrefix: `${base}/finance`,
          },
        ]
      : []),
    ...(!personal && canRecruitment
      ? [
          {
            id: "recruitment",
            label: "Oprec & Penilaian",
            href: "/workspace/recruitment",
            icon: "recruitment" as const,
            matchPrefix: "/workspace/recruitment",
          },
        ]
      : []),
  ];

  const groups: NavGroup[] = [
    { id: "utama", label: "Utama", items: utamaItems },
    { id: "kerja_unit", label: "Kerja Unit", items: kerjaUnitItems },
    { id: "koordinasi", label: "Koordinasi", items: koordinasiItems },
    { id: "komando", label: "Komando", items: komandoItems },
  ];

  return groups.filter((group) => group.items.length > 0);
}

/**
 * Menentukan apakah item navigasi sedang aktif berdasarkan `pathname`.
 * Untuk `unit-overview`, juga menyorot saat berada di halaman sub-event unit tersebut.
 */
export function isNavItemActive(item: NavItem, pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  if (item.id === "unit-overview") {
    return pathname === item.href || pathname.startsWith(`${item.href}/events/`);
  }
  if (item.exact) {
    return pathname === item.href;
  }
  const prefix = item.matchPrefix ?? item.href.split("?")[0];
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * Menyusun 5 slot bersih untuk Bottom Navigation Bar mobile (< 768px):
 * 1. Beranda, 2. Rapat QR, 3. Request, 4. Unitku, 5. Menu (trigger Bottom Sheet).
 */
export function buildMobileBottomSlots(params: {
  activeWorkspaceId: string | null;
  primaryWorkspaceId: string | null;
}): MobileNavSlot[] {
  const unitId = params.activeWorkspaceId ?? params.primaryWorkspaceId;
  return [
    { id: "home", label: "Beranda", icon: "home", href: "/workspace" },
    { id: "meetings", label: "Rapat QR", icon: "meetings", href: "/workspace/meetings" },
    {
      id: "requests",
      label: "Request",
      icon: "requests",
      href: unitId ? `/workspace/requests?from=${unitId}` : "/workspace/requests",
    },
    {
      id: "unit",
      label: "Unitku",
      icon: "unit",
      href: unitId ? `/workspace/${unitId}` : "/workspace",
    },
    { id: "menu", label: "Menu", icon: "menu", isSheetTrigger: true },
  ];
}

/** Mengambil inisial 1–2 huruf dari nama lengkap atau username untuk avatar topbar. */
export function getInitials(
  fullName: string | null | undefined,
  username: string | null | undefined,
): string {
  const cleanName = fullName?.trim();
  if (cleanName) {
    const parts = cleanName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return cleanName.slice(0, 2).toUpperCase();
  }
  const cleanUser = username?.trim();
  if (cleanUser) return cleanUser.slice(0, 2).toUpperCase();
  return "IT";
}

/** Mengambil nama panggilan pertama yang hangat untuk header sambutan. */
export function getFirstName(
  fullName: string | null | undefined,
  username: string | null | undefined,
): string {
  const cleanName = fullName?.trim();
  if (cleanName) {
    const first = cleanName.split(/\s+/)[0];
    if (first) return first;
  }
  if (username?.trim()) return username.trim();
  return "Panitia";
}
