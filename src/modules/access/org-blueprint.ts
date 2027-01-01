import type { OrgUnitType } from "./policy";

export type CommandTrack = "BPH" | "INTERNAL" | "EXTERNAL" | "PERSONAL";

export const orgCommandTracks = ["BPH", "INTERNAL", "EXTERNAL"] as const;
export type OrgCommandTrack = (typeof orgCommandTracks)[number];

export const commandTrackLabels: Record<CommandTrack, string> = {
  BPH: "BPH Inti",
  INTERNAL: "Jalur Internal",
  EXTERNAL: "Jalur Eksternal",
  PERSONAL: "Pribadi",
};

export const commandTrackShortLabels: Record<CommandTrack, string> = {
  BPH: "BPH",
  INTERNAL: "Internal",
  EXTERNAL: "Eksternal",
  PERSONAL: "Pribadi",
};

export type QuotaRoleKey =
  | "PO"
  | "BPH"
  | "KADIV"
  | "WAKADIV"
  | "KASUBDIV"
  | "WAKASUBDIV"
  | "STAFF_AHLI"
  | "STAFF";

export type HeadcountQuota = Partial<Record<QuotaRoleKey, number>>;

export interface OrgBlueprintUnit {
  code: string;
  name: string;
  unitType: OrgUnitType;
  commandTrack: OrgCommandTrack;
  parentCode: string | null;
  quota: HeadcountQuota;
  note?: string;
}

/**
 * Katalog cetak biru struktur resmi kepanitiaan pusat INI LHO ITS! 2028:
 * - 1 Unit BPH Inti (10 SDM)
 * - 10 Divisi & 17 Sub-Divisi lintas Jalur Internal & Jalur Eksternal
 * - Total kuota referensi tepat 722 SDM (mendukung sub-divisi tanpa Wakasub seperti Web Dev & Game Dev).
 * Helper ini murni read-only untuk referensi & seeding kabinet baru oleh PO/BPH.
 */
export const ILITS_2028_ORG_BLUEPRINT: readonly OrgBlueprintUnit[] = [
  // BPH Inti (10 SDM)
  {
    code: "BPH-INTI",
    name: "BPH Inti & Sekbend ILITS 2028",
    unitType: "EXECUTIVE",
    commandTrack: "BPH",
    parentCode: null,
    quota: { PO: 1, BPH: 9 },
    note: "PO, VPO Internal, VPO Eksternal, Sekretaris (4), Bendahara (3).",
  },

  // === JALUR INTERNAL (5 Divisi, 10 Sub-Divisi, 432 SDM) ===
  {
    code: "DIV-CE",
    name: "Central Event (CE)",
    unitType: "DIVISION",
    commandTrack: "INTERNAL",
    parentCode: "BPH-INTI",
    quota: { KADIV: 1, WAKADIV: 1 },
  },
  {
    code: "SUB-SPEP",
    name: "Start & End Point (SPEP)",
    unitType: "SUB_DIVISION",
    commandTrack: "INTERNAL",
    parentCode: "DIV-CE",
    quota: { KASUBDIV: 1, WAKASUBDIV: 1, STAFF_AHLI: 6, STAFF: 34 },
  },
  {
    code: "SUB-ODL",
    name: "One Day Lecture (ODL)",
    unitType: "SUB_DIVISION",
    commandTrack: "INTERNAL",
    parentCode: "DIV-CE",
    quota: { KASUBDIV: 1, WAKASUBDIV: 1, STAFF_AHLI: 6, STAFF: 36 },
  },
  {
    code: "SUB-TCP",
    name: "Technocraft Playhouse (TCP)",
    unitType: "SUB_DIVISION",
    commandTrack: "INTERNAL",
    parentCode: "DIV-CE",
    quota: { KASUBDIV: 1, WAKASUBDIV: 1, STAFF_AHLI: 6, STAFF: 36 },
  },
  {
    code: "SUB-SF",
    name: "Safari Faculty (SF)",
    unitType: "SUB_DIVISION",
    commandTrack: "INTERNAL",
    parentCode: "DIV-CE",
    quota: { KASUBDIV: 1, WAKASUBDIV: 1, STAFF_AHLI: 8, STAFF: 46 },
  },

  {
    code: "DIV-OPR",
    name: "Operational (OPR)",
    unitType: "DIVISION",
    commandTrack: "INTERNAL",
    parentCode: "BPH-INTI",
    quota: { KADIV: 1, WAKADIV: 1 },
  },
  {
    code: "SUB-LTE",
    name: "Logistic, Technical & Equipment (LTE)",
    unitType: "SUB_DIVISION",
    commandTrack: "INTERNAL",
    parentCode: "DIV-OPR",
    quota: { KASUBDIV: 1, WAKASUBDIV: 1, STAFF_AHLI: 7, STAFF: 37 },
  },
  {
    code: "SUB-SFS",
    name: "Space & Facility Support (SFS)",
    unitType: "SUB_DIVISION",
    commandTrack: "INTERNAL",
    parentCode: "DIV-OPR",
    quota: { KASUBDIV: 1, WAKASUBDIV: 1, STAFF_AHLI: 6, STAFF: 34 },
  },
  {
    code: "SUB-MED",
    name: "Medical",
    unitType: "SUB_DIVISION",
    commandTrack: "INTERNAL",
    parentCode: "DIV-OPR",
    quota: { KASUBDIV: 1, WAKASUBDIV: 1, STAFF_AHLI: 4, STAFF: 20 },
  },
  {
    code: "SUB-CON",
    name: "Consumption",
    unitType: "SUB_DIVISION",
    commandTrack: "INTERNAL",
    parentCode: "DIV-OPR",
    quota: { KASUBDIV: 1, WAKASUBDIV: 1, STAFF_AHLI: 4, STAFF: 22 },
  },

  {
    code: "DIV-IT",
    name: "IT Development (IT Dev)",
    unitType: "DIVISION",
    commandTrack: "INTERNAL",
    parentCode: "BPH-INTI",
    quota: { KADIV: 1, WAKADIV: 1 },
  },
  {
    code: "SUB-WEBDEV",
    name: "Web Development",
    unitType: "SUB_DIVISION",
    commandTrack: "INTERNAL",
    parentCode: "DIV-IT",
    quota: { KASUBDIV: 1, WAKASUBDIV: 0, STAFF_AHLI: 9, STAFF: 10 },
    note: "Struktur ramping tanpa Wakasubdiv (langsung Kasubdiv → Staff Ahli & Staff).",
  },
  {
    code: "SUB-GAMEDEV",
    name: "Game Development",
    unitType: "SUB_DIVISION",
    commandTrack: "INTERNAL",
    parentCode: "DIV-IT",
    quota: { KASUBDIV: 1, WAKASUBDIV: 0, STAFF_AHLI: 5, STAFF: 10 },
    note: "Struktur ramping tanpa Wakasubdiv.",
  },

  {
    code: "DIV-MAMOD",
    name: "Material & Method (MAMOD)",
    unitType: "DIVISION",
    commandTrack: "INTERNAL",
    parentCode: "BPH-INTI",
    quota: { KADIV: 1, WAKADIV: 1, STAFF_AHLI: 6, STAFF: 22 },
  },
  {
    code: "DIV-DAMEN",
    name: "Data Management (DAMEN)",
    unitType: "DIVISION",
    commandTrack: "INTERNAL",
    parentCode: "BPH-INTI",
    quota: { KADIV: 1, WAKADIV: 1, STAFF_AHLI: 6, STAFF: 24 },
  },

  // === JALUR EKSTERNAL (5 Divisi, 7 Sub-Divisi, 280 SDM) ===
  {
    code: "DIV-BNM",
    name: "Branding & Marketing (BNM)",
    unitType: "DIVISION",
    commandTrack: "EXTERNAL",
    parentCode: "BPH-INTI",
    quota: { KADIV: 1, WAKADIV: 1 },
  },
  {
    code: "SUB-CD",
    name: "Creative Design (CD)",
    unitType: "SUB_DIVISION",
    commandTrack: "EXTERNAL",
    parentCode: "DIV-BNM",
    quota: { KASUBDIV: 1, WAKASUBDIV: 1, STAFF_AHLI: 6, STAFF: 24 },
  },
  {
    code: "SUB-MS",
    name: "Media Social (MS)",
    unitType: "SUB_DIVISION",
    commandTrack: "EXTERNAL",
    parentCode: "DIV-BNM",
    quota: { KASUBDIV: 1, WAKASUBDIV: 1, STAFF_AHLI: 5, STAFF: 21 },
  },
  {
    code: "SUB-DOC",
    name: "Documentation & Production",
    unitType: "SUB_DIVISION",
    commandTrack: "EXTERNAL",
    parentCode: "DIV-BNM",
    quota: { KASUBDIV: 1, WAKASUBDIV: 1, STAFF_AHLI: 5, STAFF: 21 },
  },

  {
    code: "DIV-ER",
    name: "External Relation (ER)",
    unitType: "DIVISION",
    commandTrack: "EXTERNAL",
    parentCode: "BPH-INTI",
    quota: { KADIV: 1, WAKADIV: 1 },
  },
  {
    code: "SUB-PR",
    name: "Public Relation (PR)",
    unitType: "SUB_DIVISION",
    commandTrack: "EXTERNAL",
    parentCode: "DIV-ER",
    quota: { KASUBDIV: 1, WAKASUBDIV: 1, STAFF_AHLI: 6, STAFF: 26 },
  },
  {
    code: "SUB-FORDA",
    name: "Forda & Roadshow (Welcome / TOSN)",
    unitType: "SUB_DIVISION",
    commandTrack: "EXTERNAL",
    parentCode: "DIV-ER",
    quota: { KASUBDIV: 1, WAKASUBDIV: 1, STAFF_AHLI: 6, STAFF: 30 },
  },

  {
    code: "DIV-FINPAR",
    name: "Finance & Partnership",
    unitType: "DIVISION",
    commandTrack: "EXTERNAL",
    parentCode: "BPH-INTI",
    quota: { KADIV: 1, WAKADIV: 1 },
  },
  {
    code: "SUB-SPONSOR",
    name: "Sponsorship",
    unitType: "SUB_DIVISION",
    commandTrack: "EXTERNAL",
    parentCode: "DIV-FINPAR",
    quota: { KASUBDIV: 1, WAKASUBDIV: 1, STAFF_AHLI: 6, STAFF: 24 },
  },
  {
    code: "SUB-FUNDRAISING",
    name: "Fundraising (Danus)",
    unitType: "SUB_DIVISION",
    commandTrack: "EXTERNAL",
    parentCode: "DIV-FINPAR",
    quota: { KASUBDIV: 1, WAKASUBDIV: 1, STAFF_AHLI: 5, STAFF: 21 },
  },

  {
    code: "DIV-DECOR",
    name: "Decoration (DECOR)",
    unitType: "DIVISION",
    commandTrack: "EXTERNAL",
    parentCode: "BPH-INTI",
    quota: { KADIV: 1, WAKADIV: 1, STAFF_AHLI: 6, STAFF: 26 },
  },
  {
    code: "DIV-HRD",
    name: "Human Resource & Internal Culture",
    unitType: "DIVISION",
    commandTrack: "EXTERNAL",
    parentCode: "BPH-INTI",
    quota: { KADIV: 1, WAKADIV: 1, STAFF_AHLI: 4, STAFF: 14 },
  },
] as const;

export const ILITS_2028_TARGET_SDM = 722;

/** Menjumlahkan seluruh angka kuota jabatan yang valid dalam satu unit kerja. */
export function sumHeadcountQuota(quota: HeadcountQuota | null | undefined): number {
  if (!quota) return 0;
  let total = 0;
  for (const val of Object.values(quota)) {
    if (typeof val === "number" && Number.isFinite(val) && val > 0) {
      total += Math.floor(val);
    }
  }
  return total;
}

export interface BlueprintSummary {
  totalSdm: number;
  executiveCount: number;
  divisionCount: number;
  subDivisionCount: number;
  byTrack: Record<OrgCommandTrack, { unitCount: number; sdmQuota: number }>;
}

/** Menghitung ringkasan kuota cetak biru ILITS 2028 lintas jalur BPH / INTERNAL / EXTERNAL. */
export function summarizeBlueprintByTrack(
  units: ReadonlyArray<OrgBlueprintUnit> = ILITS_2028_ORG_BLUEPRINT,
): BlueprintSummary {
  const byTrack: Record<OrgCommandTrack, { unitCount: number; sdmQuota: number }> = {
    BPH: { unitCount: 0, sdmQuota: 0 },
    INTERNAL: { unitCount: 0, sdmQuota: 0 },
    EXTERNAL: { unitCount: 0, sdmQuota: 0 },
  };
  let totalSdm = 0;
  let executiveCount = 0;
  let divisionCount = 0;
  let subDivisionCount = 0;

  for (const unit of units) {
    const unitQuota = sumHeadcountQuota(unit.quota);
    totalSdm += unitQuota;
    byTrack[unit.commandTrack].unitCount += 1;
    byTrack[unit.commandTrack].sdmQuota += unitQuota;
    if (unit.unitType === "EXECUTIVE") executiveCount += 1;
    else if (unit.unitType === "DIVISION") divisionCount += 1;
    else if (unit.unitType === "SUB_DIVISION") subDivisionCount += 1;
  }

  return {
    totalSdm,
    executiveCount,
    divisionCount,
    subDivisionCount,
    byTrack,
  };
}
