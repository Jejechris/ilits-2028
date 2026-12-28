import type { FordaPermitStatus, FordaRegion } from "./types";

export type IslandGroup =
  | "SUMATRA"
  | "JAWA"
  | "BALI_NUSRA"
  | "KALIMANTAN"
  | "SULAWESI"
  | "MALUKU_PAPUA";

export type IslandFilter = "ALL" | IslandGroup;

export type ZoneReadiness = "READY" | "PROGRESS" | "ATTENTION" | "EMPTY";

export interface IndonesiaZone {
  code: string;
  label: string;
  shortLabel: string;
  islandGroup: IslandGroup;
  majorCities: string;
  pinX: number;
  pinY: number;
  svgPath: string;
  keywords: string[];
}

export interface IslandGroupMeta {
  id: IslandFilter;
  label: string;
  shortLabel: string;
  viewBox: readonly [number, number, number, number];
}

export interface ZoneReadinessMeta {
  status: ZoneReadiness;
  label: string;
  shortLabel: string;
  fill: string;
  stroke: string;
  badgeBg: string;
  badgeText: string;
}

export interface ZoneReadinessInput {
  school_permit_status: FordaPermitStatus;
  target_participants: number;
  confirmed_participants: number;
}

export interface ZoneSummary<T extends ZoneReadinessInput = FordaRegion> {
  zone: IndonesiaZone;
  regions: T[];
  readiness: ZoneReadiness;
  approvedCount: number;
  inProgressCount: number;
  notStartedCount: number;
  targetParticipants: number;
  confirmedParticipants: number;
  participantPercent: number;
}

export interface NationalFordaSummary<T extends ZoneReadinessInput = FordaRegion> {
  zones: ZoneSummary<T>[];
  unmatched: T[];
  activeZoneCount: number;
  totalZoneCount: number;
  totalForda: number;
  approvedForda: number;
  inProgressForda: number;
  attentionForda: number;
  totalTarget: number;
  totalConfirmed: number;
  participantPercent: number;
}

/** Titik referensi Kampus ITS Sukolilo, Surabaya di sistem koordinat SVG 960x400. */
export const ITS_SURABAYA_POINT = {
  x: 374,
  y: 294,
  label: "Kampus ITS Surabaya",
} as const;

export const MAP_VIEWBOX_WIDTH = 960;
export const MAP_VIEWBOX_HEIGHT = 400;

export const ISLAND_GROUPS: readonly IslandGroupMeta[] = [
  { id: "ALL", label: "Semua Nusantara", shortLabel: "Nusantara", viewBox: [0, 0, 960, 400] },
  { id: "SUMATRA", label: "Sumatra", shortLabel: "Sumatra", viewBox: [10, 32, 315, 250] },
  { id: "JAWA", label: "Jawa", shortLabel: "Jawa", viewBox: [210, 245, 220, 96] },
  { id: "BALI_NUSRA", label: "Bali-Nusra", shortLabel: "Bali-Nusra", viewBox: [396, 286, 236, 94] },
  { id: "KALIMANTAN", label: "Kalimantan", shortLabel: "Kalimantan", viewBox: [268, 56, 260, 195] },
  { id: "SULAWESI", label: "Sulawesi", shortLabel: "Sulawesi", viewBox: [466, 106, 180, 172] },
  { id: "MALUKU_PAPUA", label: "Maluku-Papua", shortLabel: "Maluku-Papua", viewBox: [610, 96, 336, 248] },
] as const;

export const ZONE_READINESS_META: Record<ZoneReadiness, ZoneReadinessMeta> = {
  READY: {
    status: "READY",
    label: "Siap",
    shortLabel: "Siap",
    fill: "#059669",
    stroke: "#34d399",
    badgeBg: "rgba(5, 150, 105, 0.18)",
    badgeText: "#6ee7b7",
  },
  PROGRESS: {
    status: "PROGRESS",
    label: "Proses surat / progres",
    shortLabel: "Proses",
    fill: "#d97706",
    stroke: "#fbbf24",
    badgeBg: "rgba(217, 119, 6, 0.2)",
    badgeText: "#fcd34d",
  },
  ATTENTION: {
    status: "ATTENTION",
    label: "Butuh pendampingan awal",
    shortLabel: "Pendampingan",
    fill: "#c2410c",
    stroke: "#fb923c",
    badgeBg: "rgba(194, 65, 12, 0.24)",
    badgeText: "#fdba74",
  },
  EMPTY: {
    status: "EMPTY",
    label: "Belum terdaftar",
    shortLabel: "Kosong",
    fill: "#334b68",
    stroke: "#526f91",
    badgeBg: "rgba(148, 163, 184, 0.16)",
    badgeText: "#cbd5e1",
  },
};

/**
 * 14 zona/korwil representatif jaringan Forum Daerah INI LHO ITS! se-Indonesia.
 * Siluet SVG diproyeksikan proporsional pada kanvas viewBox="0 0 960 400"
 * (bujur ~94.5°E–142.0°E, lintang ~6.8°N–11.5°S).
 */
export const INDONESIA_ZONES: readonly IndonesiaZone[] = [
  {
    code: "SUM_UT",
    label: "Aceh & Sumatra Utara",
    shortLabel: "Aceh & Sumut",
    islandGroup: "SUMATRA",
    majorCities: "Medan, Banda Aceh, Binjai, Pematangsiantar",
    pinX: 99,
    pinY: 88,
    svgPath:
      "M 34 49 L 49 52 L 70 56 L 88 69 L 101 83 L 116 93 L 128 106 L 132 118 L 118 134 L 109 145 L 100 132 L 94 116 L 78 102 L 62 88 L 46 72 Z M 74 128 L 82 126 L 86 136 L 79 142 L 73 136 Z",
    keywords: [
      "aceh",
      "banda aceh",
      "lhokseumawe",
      "langsa",
      "sabang",
      "meulaboh",
      "sumatra utara",
      "sumatera utara",
      "sumut",
      "medan",
      "binjai",
      "pematangsiantar",
      "pematang siantar",
      "siantar",
      "tebing tinggi",
      "tanjungbalai",
      "tanjung balai",
      "sibolga",
      "padangsidimpuan",
      "deli serdang",
      "toba",
      "nias",
      "kisaran",
      "rantauprapat",
    ],
  },
  {
    code: "SUM_BAR",
    label: "Sumatra Barat, Riau & Kepri",
    shortLabel: "Sumbar, Riau & Kepri",
    islandGroup: "SUMATRA",
    majorCities: "Padang, Pekanbaru, Batam, Bukittinggi",
    pinX: 150,
    pinY: 152,
    svgPath:
      "M 109 145 L 118 134 L 132 118 L 154 123 L 175 133 L 188 148 L 194 161 L 176 169 L 158 182 L 146 196 L 136 184 L 128 168 L 116 154 Z M 199 132 L 209 131 L 211 139 L 201 140 Z M 214 134 L 224 133 L 226 142 L 216 143 Z M 108 176 L 115 178 L 118 188 L 111 187 Z M 120 194 L 127 196 L 129 205 L 122 204 Z",
    keywords: [
      "sumatra barat",
      "sumatera barat",
      "sumbar",
      "padang",
      "bukittinggi",
      "payakumbuh",
      "solok",
      "pariaman",
      "padang panjang",
      "riau",
      "pekanbaru",
      "dumai",
      "bengkalis",
      "siak",
      "kampar",
      "duri",
      "kepri",
      "kepulauan riau",
      "batam",
      "tanjungpinang",
      "tanjung pinang",
      "bintan",
      "karimun",
      "natuna",
    ],
  },
  {
    code: "SUM_SEL",
    label: "Sumatra Selatan, Lampung, Jambi & Bengkulu",
    shortLabel: "Sumbagsel & Babel",
    islandGroup: "SUMATRA",
    majorCities: "Palembang, Bandar Lampung, Jambi, Bengkulu, Pangkalpinang",
    pinX: 215,
    pinY: 216,
    svgPath:
      "M 146 196 L 158 182 L 176 169 L 194 161 L 209 175 L 224 192 L 235 208 L 241 224 L 238 244 L 239 264 L 226 268 L 213 261 L 194 248 L 173 231 L 155 212 Z M 242 191 L 253 189 L 259 203 L 254 214 L 245 208 Z M 267 205 L 277 205 L 278 216 L 268 217 Z",
    keywords: [
      "sumatra selatan",
      "sumatera selatan",
      "sumsel",
      "sumbagsel",
      "palembang",
      "lubuklinggau",
      "prabumulih",
      "pagar alam",
      "muara enim",
      "lahat",
      "lampung",
      "bandar lampung",
      "metro",
      "jambi",
      "sungai penuh",
      "bengkulu",
      "bangka",
      "belitung",
      "bangka belitung",
      "babel",
      "pangkalpinang",
      "pangkal pinang",
    ],
  },
  {
    code: "JABODETABEK",
    label: "DKI Jakarta, Banten & Bodetabek",
    shortLabel: "Jabodetabek & Banten",
    islandGroup: "JAWA",
    majorCities: "Jakarta, Bogor, Depok, Tangerang, Bekasi, Serang, Cilegon",
    pinX: 253,
    pinY: 277,
    svgPath:
      "M 227 285 L 236 273 L 245 269 L 259 271 L 267 270 L 269 282 L 261 289 L 246 289 L 235 289 Z",
    keywords: [
      "jabodetabek",
      "bodetabek",
      "jakarta",
      "dki",
      "dki jakarta",
      "jaksel",
      "jakpus",
      "jakbar",
      "jaktim",
      "jakut",
      "banten",
      "serang",
      "cilegon",
      "tangerang",
      "tangerang selatan",
      "tangsel",
      "bogor",
      "depok",
      "bekasi",
      "cikarang",
      "bintaro",
      "lebak",
      "pandeglang",
    ],
  },
  {
    code: "JABAR",
    label: "Jawa Barat",
    shortLabel: "Jawa Barat",
    islandGroup: "JAWA",
    majorCities: "Bandung, Cirebon, Tasikmalaya, Sukabumi, Karawang",
    pinX: 281,
    pinY: 288,
    svgPath:
      "M 267 270 L 278 273 L 288 273 L 293 282 L 297 285 L 295 303 L 282 302 L 268 298 L 259 292 L 261 289 L 269 282 Z",
    keywords: [
      "jawa barat",
      "jabar",
      "bandung",
      "cimahi",
      "cirebon",
      "tasikmalaya",
      "tasik",
      "sukabumi",
      "garut",
      "karawang",
      "purwakarta",
      "subang",
      "sumedang",
      "indramayu",
      "majalengka",
      "kuningan",
      "ciamis",
      "cianjur",
      "pangandaran",
      "priangan",
    ],
  },
  {
    code: "JATENG_DIY",
    label: "Jawa Tengah & DIY",
    shortLabel: "Jateng & DIY",
    islandGroup: "JAWA",
    majorCities: "Semarang, Yogyakarta, Solo, Purwokerto, Tegal, Magelang",
    pinX: 325,
    pinY: 296,
    svgPath:
      "M 297 285 L 312 286 L 326 287 L 336 279 L 346 281 L 351 284 L 346 297 L 341 310 L 326 308 L 310 304 L 295 303 Z",
    keywords: [
      "jawa tengah",
      "jateng",
      "diy",
      "yogyakarta",
      "jogjakarta",
      "jogja",
      "sleman",
      "bantul",
      "gunungkidul",
      "kulon progo",
      "semarang",
      "solo",
      "surakarta",
      "soloraya",
      "purwokerto",
      "banyumas",
      "tegal",
      "pekalongan",
      "magelang",
      "salatiga",
      "kudus",
      "pati",
      "jepara",
      "demak",
      "kendal",
      "klaten",
      "boyolali",
      "sragen",
      "karanganyar",
      "wonogiri",
      "sukoharjo",
      "cilacap",
      "kebumen",
      "purworejo",
      "wonosobo",
      "temanggung",
      "brebes",
      "pemalang",
      "batang",
      "blora",
      "rembang",
      "grobogan",
      "purbalingga",
      "banjarnegara",
    ],
  },
  {
    code: "JATIM",
    label: "Jawa Timur",
    shortLabel: "Jawa Timur",
    islandGroup: "JAWA",
    majorCities: "Surabaya, Malang, Sidoarjo, Gresik, Kediri, Jember, Madiun, Madura, Banyuwangi",
    pinX: 381,
    pinY: 306,
    svgPath:
      "M 351 284 L 366 287 L 374 294 L 388 298 L 405 298 L 407 313 L 392 315 L 373 313 L 356 312 L 341 310 L 346 297 Z M 377 286 L 394 285 L 403 288 L 399 292 L 380 291 Z",
    keywords: [
      "jawa timur",
      "jatim",
      "surabaya",
      "malang",
      "malang raya",
      "batu",
      "sidoarjo",
      "gresik",
      "kediri",
      "jember",
      "madiun",
      "madura",
      "bangkalan",
      "sampang",
      "pamekasan",
      "sumenep",
      "banyuwangi",
      "lamongan",
      "mojokerto",
      "bojonegoro",
      "tulungagung",
      "blitar",
      "pasuruan",
      "probolinggo",
      "tuban",
      "jombang",
      "nganjuk",
      "ponorogo",
      "pacitan",
      "trenggalek",
      "lumajang",
      "bondowoso",
      "situbondo",
      "ngawi",
      "magetan",
    ],
  },
  {
    code: "BALI_NUSRA",
    label: "Bali, NTB & NTT",
    shortLabel: "Bali & Nusra",
    islandGroup: "BALI_NUSRA",
    majorCities: "Denpasar, Mataram, Lombok, Kupang, Flores, Sumbawa",
    pinX: 440,
    pinY: 319,
    svgPath:
      "M 411 314 L 422 312 L 429 318 L 423 324 L 414 321 Z M 434 314 L 444 313 L 447 322 L 437 324 Z M 453 317 L 469 315 L 485 316 L 496 319 L 491 326 L 474 325 L 456 325 Z M 506 318 L 526 315 L 548 315 L 569 314 L 566 322 L 542 323 L 519 324 L 505 322 Z M 576 314 L 591 313 L 591 319 L 577 320 Z M 493 335 L 509 333 L 525 340 L 521 347 L 503 345 L 494 341 Z M 572 346 L 592 335 L 606 329 L 609 336 L 592 347 L 577 354 Z",
    keywords: [
      "bali",
      "denpasar",
      "badung",
      "gianyar",
      "singaraja",
      "buleleng",
      "tabanan",
      "klungkung",
      "karangasem",
      "jembrana",
      "bangli",
      "ntb",
      "nusa tenggara barat",
      "lombok",
      "mataram",
      "sumbawa",
      "bima",
      "dompu",
      "ntt",
      "nusa tenggara timur",
      "kupang",
      "flores",
      "maumere",
      "ende",
      "labuan bajo",
      "sumba",
      "waingapu",
      "timor",
      "atambua",
      "nusra",
      "nusa tenggara",
    ],
  },
  {
    code: "KAL_BAR",
    label: "Kalimantan Barat & Tengah",
    shortLabel: "Kalbar & Kalteng",
    islandGroup: "KALIMANTAN",
    majorCities: "Pontianak, Palangkaraya, Singkawang, Sampit",
    pinX: 348,
    pinY: 174,
    svgPath:
      "M 299 117 L 318 125 L 344 134 L 372 132 L 396 135 L 404 156 L 408 184 L 404 214 L 386 219 L 366 215 L 346 220 L 325 217 L 317 196 L 311 174 L 304 156 L 298 136 Z",
    keywords: [
      "kalimantan barat",
      "kalbar",
      "pontianak",
      "singkawang",
      "ketapang",
      "sintang",
      "sambas",
      "kapuas hulu",
      "kalimantan tengah",
      "kalteng",
      "palangkaraya",
      "palangka raya",
      "sampit",
      "pangkalan bun",
      "kotawaringin",
    ],
  },
  {
    code: "KAL_TIM",
    label: "Kalimantan Timur, Selatan & Utara",
    shortLabel: "Kaltim, Kalsel & Kaltara",
    islandGroup: "KALIMANTAN",
    majorCities: "Balikpapan, Samarinda, Banjarmasin, Tarakan, Bontang",
    pinX: 446,
    pinY: 164,
    svgPath:
      "M 396 135 L 416 115 L 435 94 L 452 74 L 473 77 L 474 96 L 482 117 L 496 133 L 483 145 L 467 162 L 455 182 L 446 205 L 436 227 L 420 232 L 409 222 L 404 214 L 408 184 L 404 156 Z",
    keywords: [
      "kalimantan timur",
      "kaltim",
      "balikpapan",
      "samarinda",
      "bontang",
      "kutai",
      "tenggarong",
      "berau",
      "sangatta",
      "penajam",
      "kalimantan selatan",
      "kalsel",
      "banjarmasin",
      "banjarbaru",
      "martapura",
      "kotabaru",
      "tabalong",
      "kalimantan utara",
      "kaltara",
      "tarakan",
      "nunukan",
      "bulungan",
      "tanjung selor",
      "malinau",
    ],
  },
  {
    code: "SUL_SEL",
    label: "Sulawesi Selatan, Barat & Tenggara",
    shortLabel: "Sulsel, Sulbar & Sultra",
    islandGroup: "SULAWESI",
    majorCities: "Makassar, Parepare, Kendari, Mamuju, Palopo",
    pinX: 513,
    pinY: 238,
    svgPath:
      "M 503 192 L 519 196 L 540 198 L 556 214 L 569 233 L 563 244 L 551 238 L 540 218 L 527 212 L 522 235 L 519 257 L 506 259 L 500 248 L 504 224 L 496 206 Z M 566 246 L 575 245 L 577 259 L 568 261 Z",
    keywords: [
      "sulawesi selatan",
      "sulsel",
      "makassar",
      "makasar",
      "parepare",
      "pare pare",
      "palopo",
      "gowa",
      "maros",
      "bone",
      "bulukumba",
      "sinjai",
      "pinrang",
      "toraja",
      "sulawesi barat",
      "sulbar",
      "mamuju",
      "majene",
      "polewali",
      "sulawesi tenggara",
      "sultra",
      "kendari",
      "baubau",
      "bau bau",
      "kolaka",
      "buton",
      "muna",
      "wakatobi",
    ],
  },
  {
    code: "SUL_UT",
    label: "Sulawesi Utara, Tengah & Gorontalo",
    shortLabel: "Sulut, Sulteng & Gorontalo",
    islandGroup: "SULAWESI",
    majorCities: "Manado, Palu, Gorontalo, Bitung, Luwuk",
    pinX: 558,
    pinY: 141,
    svgPath:
      "M 611 124 L 596 137 L 574 145 L 548 148 L 531 153 L 532 173 L 557 168 L 582 165 L 584 173 L 558 184 L 540 198 L 519 196 L 503 192 L 509 170 L 513 147 L 519 138 L 543 139 L 573 136 L 597 128 Z",
    keywords: [
      "sulawesi utara",
      "sulut",
      "manado",
      "bitung",
      "tomohon",
      "kotamobagu",
      "minahasa",
      "sangihe",
      "sulawesi tengah",
      "sulteng",
      "palu",
      "luwuk",
      "poso",
      "tolitoli",
      "morowali",
      "donggala",
      "gorontalo",
    ],
  },
  {
    code: "MALUKU",
    label: "Maluku & Maluku Utara",
    shortLabel: "Maluku & Malut",
    islandGroup: "MALUKU_PAPUA",
    majorCities: "Ambon, Ternate, Tidore, Tual, Sofifi",
    pinX: 678,
    pinY: 215,
    svgPath:
      "M 664 114 L 672 117 L 671 132 L 685 126 L 687 133 L 672 142 L 684 148 L 681 154 L 669 148 L 670 166 L 663 166 L 661 143 L 656 132 Z M 631 216 L 649 214 L 653 224 L 637 228 Z M 665 212 L 694 208 L 722 214 L 718 223 L 690 220 L 666 221 Z M 670 225 L 679 225 L 679 231 L 670 231 Z M 656 181 L 672 180 L 672 187 L 657 187 Z M 747 262 L 755 261 L 756 273 L 748 273 Z M 723 291 L 734 289 L 732 307 L 721 306 Z",
    keywords: [
      "maluku",
      "maluku utara",
      "malut",
      "ambon",
      "ternate",
      "tidore",
      "tual",
      "masohi",
      "halmahera",
      "seram",
      "buru",
      "namlea",
      "saumlaki",
      "tobelo",
      "sofifi",
    ],
  },
  {
    code: "PAPUA",
    label: "Papua & Papua Barat",
    shortLabel: "Tanah Papua",
    islandGroup: "MALUKU_PAPUA",
    majorCities: "Jayapura, Sorong, Merauke, Timika, Manokwari",
    pinX: 852,
    pinY: 236,
    svgPath:
      "M 726 168 L 756 164 L 781 174 L 782 197 L 795 215 L 820 206 L 852 192 L 888 195 L 921 204 L 921 325 L 901 327 L 883 310 L 866 286 L 836 252 L 800 232 L 778 214 L 758 215 L 748 204 L 767 195 L 745 193 L 729 183 Z M 811 174 L 825 175 L 825 182 L 811 181 Z M 818 189 L 841 189 L 841 195 L 818 195 Z M 721 155 L 737 156 L 736 162 L 721 161 Z",
    keywords: [
      "papua",
      "papua barat",
      "papua selatan",
      "papua tengah",
      "papua pegunungan",
      "papua barat daya",
      "jayapura",
      "sorong",
      "merauke",
      "timika",
      "mimika",
      "manokwari",
      "biak",
      "nabire",
      "wamena",
      "fakfak",
      "kaimana",
      "sentani",
    ],
  },
] as const;

const ZONE_BY_CODE = new Map<string, IndonesiaZone>(
  INDONESIA_ZONES.map((zone) => [zone.code, zone]),
);

/** Alias kode provinsi ISO 3166-2:ID / singkatan umum agar kompatibel dengan berbagai format kode. */
const PROVINCE_CODE_ALIASES: Record<string, string> = {
  AC: "SUM_UT",
  ACEH: "SUM_UT",
  SU: "SUM_UT",
  SUMUT: "SUM_UT",
  SB: "SUM_BAR",
  SUMBAR: "SUM_BAR",
  RI: "SUM_BAR",
  RIAU: "SUM_BAR",
  KR: "SUM_BAR",
  KEPRI: "SUM_BAR",
  JA: "SUM_SEL",
  JAMBI: "SUM_SEL",
  SS: "SUM_SEL",
  SUMSEL: "SUM_SEL",
  BE: "SUM_SEL",
  BB: "SUM_SEL",
  BABEL: "SUM_SEL",
  LA: "SUM_SEL",
  LAMPUNG: "SUM_SEL",
  JK: "JABODETABEK",
  DKI: "JABODETABEK",
  BT: "JABODETABEK",
  BANTEN: "JABODETABEK",
  JB: "JABAR",
  JT: "JATENG_DIY",
  JATENG: "JATENG_DIY",
  YO: "JATENG_DIY",
  DIY: "JATENG_DIY",
  JI: "JATIM",
  BA: "BALI_NUSRA",
  BALI: "BALI_NUSRA",
  NB: "BALI_NUSRA",
  NTB: "BALI_NUSRA",
  NT: "BALI_NUSRA",
  NTT: "BALI_NUSRA",
  KB: "KAL_BAR",
  KALBAR: "KAL_BAR",
  KT: "KAL_BAR",
  KALTENG: "KAL_BAR",
  KS: "KAL_TIM",
  KALSEL: "KAL_TIM",
  KI: "KAL_TIM",
  KALTIM: "KAL_TIM",
  KU: "KAL_TIM",
  KALTARA: "KAL_TIM",
  SN: "SUL_SEL",
  SULSEL: "SUL_SEL",
  SR: "SUL_SEL",
  SULBAR: "SUL_SEL",
  SG: "SUL_SEL",
  SULTRA: "SUL_SEL",
  SA: "SUL_UT",
  SULUT: "SUL_UT",
  ST: "SUL_UT",
  SULTENG: "SUL_UT",
  GO: "SUL_UT",
  GORONTALO: "SUL_UT",
  MA: "MALUKU",
  MU: "MALUKU",
  MALUT: "MALUKU",
  PA: "PAPUA",
  PB: "PAPUA",
};

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface CompiledKeyword {
  zone: IndonesiaZone;
  keyword: string;
  regex: RegExp;
  score: number;
}

const COMPILED_KEYWORDS: readonly CompiledKeyword[] = INDONESIA_ZONES.flatMap((zone) =>
  zone.keywords.map((keyword) => ({
    zone,
    keyword,
    regex: new RegExp(`(?<![a-z0-9])${escapeRegExp(keyword)}(?![a-z0-9])`, "i"),
    // Prioritaskan kecocokan frasa lebih panjang; beri bobot ekstra bagi kota Jabodetabek (Bogor/Bekasi/Depok/Tangerang)
    // agar "Forda Bogor Jawa Barat" tetap mengarah ke JABODETABEK.
    score: keyword.length + (zone.code === "JABODETABEK" ? 6 : 0),
  })),
);

function normalizeSearchText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Mengambil definisi zona berdasarkan kode korwil (`JATIM`, `SUM_UT`, dll.). */
export function getIndonesiaZoneByCode(code: string | null | undefined): IndonesiaZone | null {
  if (!code) return null;
  const normalized = code.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (!normalized) return null;
  const direct = ZONE_BY_CODE.get(normalized);
  if (direct) return direct;
  const aliased = PROVINCE_CODE_ALIASES[normalized];
  return aliased ? (ZONE_BY_CODE.get(aliased) ?? null) : null;
}

/**
 * Menentukan zona korwil Indonesia untuk sebuah Forda.
 * Memprioritaskan `provinceCode` eksplisit, lalu fallback ke fuzzy keyword matching pada `regionName`.
 */
export function resolveIndonesiaZone(
  provinceCode: string | null | undefined,
  regionName: string,
): IndonesiaZone | null {
  const fromCode = getIndonesiaZoneByCode(provinceCode);
  if (fromCode) return fromCode;

  const normalizedName = normalizeSearchText(regionName || "");
  if (!normalizedName) return null;

  let bestZone: IndonesiaZone | null = null;
  let bestScore = -1;

  for (const entry of COMPILED_KEYWORDS) {
    if (entry.regex.test(normalizedName) && entry.score > bestScore) {
      bestScore = entry.score;
      bestZone = entry.zone;
    }
  }

  return bestZone;
}

/**
 * Menghitung status kesiapan warna untuk sekumpulan Forda pada satu zona korwil:
 * - EMPTY: belum ada Forda terdaftar
 * - ATTENTION (#c2410c): ada daerah yang belum mulai izin sekolah (`NOT_STARTED`)
 * - READY (#059669): semua (atau mayoritas tanpa NOT_STARTED) izin sekolah disetujui & rasio peserta >= 60%
 * - PROGRESS (#d97706): ada izin sedang berproses / sebagian disetujui / rasio peserta belum mencapai 60%
 */
export function computeZoneReadiness(
  regions: ReadonlyArray<ZoneReadinessInput>,
): ZoneReadiness {
  if (regions.length === 0) return "EMPTY";

  let approvedCount = 0;
  let notStartedCount = 0;
  let totalTarget = 0;
  let totalConfirmed = 0;

  for (const region of regions) {
    if (region.school_permit_status === "APPROVED") {
      approvedCount += 1;
    } else if (region.school_permit_status === "NOT_STARTED") {
      notStartedCount += 1;
    }
    totalTarget += Math.max(0, region.target_participants);
    totalConfirmed += Math.max(0, region.confirmed_participants);
  }

  if (notStartedCount > 0) {
    return "ATTENTION";
  }

  const participantRatio = totalTarget > 0 ? totalConfirmed / totalTarget : 1;
  const allApproved = approvedCount === regions.length;
  const majorityApproved = approvedCount > regions.length / 2;

  if ((allApproved || majorityApproved) && participantRatio >= 0.6) {
    return "READY";
  }

  return "PROGRESS";
}

/** Mengelompokkan daftar Forda ke dalam 14 zona korwil Indonesia + metrik kesiapan nasional. */
export function summarizeIndonesiaZones<
  T extends ZoneReadinessInput & { region_name: string; province_code?: string | null },
>(regions: ReadonlyArray<T>): NationalFordaSummary<T> {
  const grouped = new Map<string, T[]>();
  for (const zone of INDONESIA_ZONES) {
    grouped.set(zone.code, []);
  }

  const unmatched: T[] = [];
  for (const region of regions) {
    const resolved = resolveIndonesiaZone(region.province_code, region.region_name);
    if (resolved) {
      grouped.get(resolved.code)?.push(region);
    } else {
      unmatched.push(region);
    }
  }

  let activeZoneCount = 0;
  const zones: ZoneSummary<T>[] = INDONESIA_ZONES.map((zone) => {
    const zoneRegions = grouped.get(zone.code) ?? [];
    if (zoneRegions.length > 0) activeZoneCount += 1;

    const approvedCount = zoneRegions.filter((r) => r.school_permit_status === "APPROVED").length;
    const inProgressCount = zoneRegions.filter((r) => r.school_permit_status === "IN_PROGRESS").length;
    const notStartedCount = zoneRegions.filter((r) => r.school_permit_status === "NOT_STARTED").length;
    const targetParticipants = zoneRegions.reduce((sum, r) => sum + Math.max(0, r.target_participants), 0);
    const confirmedParticipants = zoneRegions.reduce((sum, r) => sum + Math.max(0, r.confirmed_participants), 0);
    const participantPercent =
      targetParticipants > 0
        ? Math.min(100, Math.round((confirmedParticipants / targetParticipants) * 100))
        : 0;

    return {
      zone,
      regions: zoneRegions,
      readiness: computeZoneReadiness(zoneRegions),
      approvedCount,
      inProgressCount,
      notStartedCount,
      targetParticipants,
      confirmedParticipants,
      participantPercent,
    };
  });

  const totalForda = regions.length;
  const approvedForda = regions.filter((r) => r.school_permit_status === "APPROVED").length;
  const inProgressForda = regions.filter((r) => r.school_permit_status === "IN_PROGRESS").length;
  const attentionForda = regions.filter((r) => r.school_permit_status === "NOT_STARTED").length;
  const totalTarget = regions.reduce((sum, r) => sum + Math.max(0, r.target_participants), 0);
  const totalConfirmed = regions.reduce((sum, r) => sum + Math.max(0, r.confirmed_participants), 0);
  const participantPercent =
    totalTarget > 0 ? Math.min(100, Math.round((totalConfirmed / totalTarget) * 100)) : 0;

  return {
    zones,
    unmatched,
    activeZoneCount,
    totalZoneCount: INDONESIA_ZONES.length,
    totalForda,
    approvedForda,
    inProgressForda,
    attentionForda,
    totalTarget,
    totalConfirmed,
    participantPercent,
  };
}
