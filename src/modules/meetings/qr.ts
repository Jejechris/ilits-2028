/**
 * Encoder QR Code standar ISO/IEC 18004 (Byte mode) murni dalam TypeScript
 * tanpa ketergantungan eksternal. Mendukung Version 1..9 (hingga 230 byte UTF-8
 * pada ECC level L, atau hingga 180 byte UTF-8 pada ECC level M).
 */

export type QrEccLevel = "L" | "M";

export interface QrSvgData {
  size: number;
  path: string;
}

interface QrVersionSpec {
  version: number;
  alignmentCoords: readonly number[];
  ecc: Record<
    QrEccLevel,
    {
      dataCodewords: number;
      ecCodewordsPerBlock: number;
      group1Blocks: number;
      group1DataCodewords: number;
      group2Blocks: number;
      group2DataCodewords: number;
    }
  >;
}

/**
 * Spesifikasi Version 1..9 berdasarkan ISO/IEC 18004 Table 9 & Annex E Table E.1.
 * Seluruh Version 1..9 menggunakan 8-bit character count indicator pada Byte mode.
 */
const QR_VERSIONS: readonly QrVersionSpec[] = [
  {
    version: 1,
    alignmentCoords: [],
    ecc: {
      L: { dataCodewords: 19, ecCodewordsPerBlock: 7, group1Blocks: 1, group1DataCodewords: 19, group2Blocks: 0, group2DataCodewords: 0 },
      M: { dataCodewords: 16, ecCodewordsPerBlock: 10, group1Blocks: 1, group1DataCodewords: 16, group2Blocks: 0, group2DataCodewords: 0 },
    },
  },
  {
    version: 2,
    alignmentCoords: [6, 18],
    ecc: {
      L: { dataCodewords: 34, ecCodewordsPerBlock: 10, group1Blocks: 1, group1DataCodewords: 34, group2Blocks: 0, group2DataCodewords: 0 },
      M: { dataCodewords: 28, ecCodewordsPerBlock: 16, group1Blocks: 1, group1DataCodewords: 28, group2Blocks: 0, group2DataCodewords: 0 },
    },
  },
  {
    version: 3,
    alignmentCoords: [6, 22],
    ecc: {
      L: { dataCodewords: 55, ecCodewordsPerBlock: 15, group1Blocks: 1, group1DataCodewords: 55, group2Blocks: 0, group2DataCodewords: 0 },
      M: { dataCodewords: 44, ecCodewordsPerBlock: 26, group1Blocks: 1, group1DataCodewords: 44, group2Blocks: 0, group2DataCodewords: 0 },
    },
  },
  {
    version: 4,
    alignmentCoords: [6, 26],
    ecc: {
      L: { dataCodewords: 80, ecCodewordsPerBlock: 20, group1Blocks: 1, group1DataCodewords: 80, group2Blocks: 0, group2DataCodewords: 0 },
      M: { dataCodewords: 64, ecCodewordsPerBlock: 18, group1Blocks: 2, group1DataCodewords: 32, group2Blocks: 0, group2DataCodewords: 0 },
    },
  },
  {
    version: 5,
    alignmentCoords: [6, 30],
    ecc: {
      L: { dataCodewords: 108, ecCodewordsPerBlock: 26, group1Blocks: 1, group1DataCodewords: 108, group2Blocks: 0, group2DataCodewords: 0 },
      M: { dataCodewords: 86, ecCodewordsPerBlock: 24, group1Blocks: 2, group1DataCodewords: 43, group2Blocks: 0, group2DataCodewords: 0 },
    },
  },
  {
    version: 6,
    alignmentCoords: [6, 34],
    ecc: {
      L: { dataCodewords: 136, ecCodewordsPerBlock: 18, group1Blocks: 2, group1DataCodewords: 68, group2Blocks: 0, group2DataCodewords: 0 },
      M: { dataCodewords: 108, ecCodewordsPerBlock: 16, group1Blocks: 4, group1DataCodewords: 27, group2Blocks: 0, group2DataCodewords: 0 },
    },
  },
  {
    version: 7,
    alignmentCoords: [6, 22, 38],
    ecc: {
      L: { dataCodewords: 156, ecCodewordsPerBlock: 20, group1Blocks: 2, group1DataCodewords: 78, group2Blocks: 0, group2DataCodewords: 0 },
      M: { dataCodewords: 124, ecCodewordsPerBlock: 18, group1Blocks: 4, group1DataCodewords: 31, group2Blocks: 0, group2DataCodewords: 0 },
    },
  },
  {
    version: 8,
    alignmentCoords: [6, 24, 42],
    ecc: {
      L: { dataCodewords: 194, ecCodewordsPerBlock: 24, group1Blocks: 2, group1DataCodewords: 97, group2Blocks: 0, group2DataCodewords: 0 },
      M: { dataCodewords: 154, ecCodewordsPerBlock: 22, group1Blocks: 2, group1DataCodewords: 38, group2Blocks: 2, group2DataCodewords: 39 },
    },
  },
  {
    version: 9,
    alignmentCoords: [6, 26, 46],
    ecc: {
      L: { dataCodewords: 232, ecCodewordsPerBlock: 30, group1Blocks: 2, group1DataCodewords: 116, group2Blocks: 0, group2DataCodewords: 0 },
      M: { dataCodewords: 182, ecCodewordsPerBlock: 22, group1Blocks: 3, group1DataCodewords: 36, group2Blocks: 2, group2DataCodewords: 37 },
    },
  },
];

// Indikator 2-bit tingkat koreksi galat sesuai ISO/IEC 18004 Table 25
const ECC_FORMAT_INDICATOR: Record<QrEccLevel, number> = {
  L: 0b01,
  M: 0b00,
};

// Polinomial primitif GF(256) untuk QR Code: x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
const GF_PRIMITIVE = 0x11d;
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(function initGaloisField() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= GF_PRIMITIVE;
    }
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

/** Membangun polinomial generator Reed-Solomon berderajat `degree` di atas GF(256). */
function rsGeneratorPolynomial(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

/** Menghitung `ecLength` codeword Reed-Solomon untuk satu blok data. */
function rsComputeRemainder(data: Uint8Array, ecLength: number): Uint8Array {
  const gen = rsGeneratorPolynomial(ecLength);
  const rem = new Uint8Array(ecLength);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecLength - 1; j++) {
      rem[j] = rem[j + 1];
    }
    rem[ecLength - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLength; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function selectVersion(byteLength: number, ecc: QrEccLevel): QrVersionSpec {
  for (const spec of QR_VERSIONS) {
    const capacity = spec.ecc[ecc].dataCodewords - 2; // 4-bit mode + 8-bit count = 12 bit
    if (byteLength <= capacity) {
      return spec;
    }
  }
  const maxBytes = QR_VERSIONS[QR_VERSIONS.length - 1].ecc[ecc].dataCodewords - 2;
  throw new RangeError(`Teks QR Code melebihi kapasitas maksimum (${maxBytes} byte pada ECC ${ecc}).`);
}

function appendBits(out: number[], value: number, bitCount: number): void {
  for (let i = bitCount - 1; i >= 0; i--) {
    out.push((value >>> i) & 1);
  }
}

function encodeDataCodewords(bytes: Uint8Array, dataCodewords: number): Uint8Array {
  const totalBits = dataCodewords * 8;
  const bits: number[] = [];

  // Mode Byte (0100) + 8-bit panjang data (valid untuk Version 1..9)
  appendBits(bits, 0b0100, 4);
  appendBits(bits, bytes.length, 8);
  for (let i = 0; i < bytes.length; i++) {
    appendBits(bits, bytes[i], 8);
  }

  // Terminator maksimum 4 bit nol
  const terminatorLen = Math.min(4, totalBits - bits.length);
  for (let i = 0; i < terminatorLen; i++) {
    bits.push(0);
  }

  // Pad nol hingga kelipatan 8 bit
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const codewords = new Uint8Array(dataCodewords);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let b = 0; b < 8; b++) {
      val = (val << 1) | bits[i + b];
    }
    codewords[byteIdx++] = val;
  }

  // Pad codeword bergantian 0xEC dan 0x11 sesuai ISO/IEC 18004 Section 7.4.9
  const padBytes = [0xec, 0x11];
  let padTurn = 0;
  while (byteIdx < dataCodewords) {
    codewords[byteIdx++] = padBytes[padTurn & 1];
    padTurn++;
  }

  return codewords;
}

function interleaveBlocks(dataCodewords: Uint8Array, spec: QrVersionSpec, ecc: QrEccLevel): boolean[] {
  const cfg = spec.ecc[ecc];
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];

  let offset = 0;
  for (let i = 0; i < cfg.group1Blocks; i++) {
    const block = dataCodewords.subarray(offset, offset + cfg.group1DataCodewords);
    offset += cfg.group1DataCodewords;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeRemainder(block, cfg.ecCodewordsPerBlock));
  }
  for (let i = 0; i < cfg.group2Blocks; i++) {
    const block = dataCodewords.subarray(offset, offset + cfg.group2DataCodewords);
    offset += cfg.group2DataCodewords;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeRemainder(block, cfg.ecCodewordsPerBlock));
  }

  const maxDataLen = Math.max(cfg.group1DataCodewords, cfg.group2DataCodewords);
  const interleaved: number[] = [];

  for (let i = 0; i < maxDataLen; i++) {
    for (let b = 0; b < dataBlocks.length; b++) {
      if (i < dataBlocks[b].length) {
        interleaved.push(dataBlocks[b][i]);
      }
    }
  }

  for (let i = 0; i < cfg.ecCodewordsPerBlock; i++) {
    for (let b = 0; b < ecBlocks.length; b++) {
      interleaved.push(ecBlocks[b][i]);
    }
  }

  const bits: boolean[] = [];
  for (let i = 0; i < interleaved.length; i++) {
    const cw = interleaved[i];
    for (let bit = 7; bit >= 0; bit--) {
      bits.push(((cw >>> bit) & 1) === 1);
    }
  }
  return bits;
}

/** Menghitung BCH(15, 5) + XOR mask 0x5412 untuk Format Information. */
function computeFormatBits(ecc: QrEccLevel, mask: number): number {
  const data = (ECC_FORMAT_INDICATOR[ecc] << 3) | (mask & 0b111);
  let rem = data << 10;
  for (let i = 4; i >= 0; i--) {
    if (rem & (1 << (i + 10))) {
      rem ^= 0x537 << i;
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

/** Menghitung BCH(18, 6) untuk Version Information (Version >= 7). */
function computeVersionBits(version: number): number {
  let rem = version << 12;
  for (let i = 5; i >= 0; i--) {
    if (rem & (1 << (i + 12))) {
      rem ^= 0x1f25 << i;
    }
  }
  return (version << 12) | rem;
}

function createGrid(size: number): boolean[][] {
  return Array.from({ length: size }, () => Array<boolean>(size).fill(false));
}

function cloneGrid(grid: boolean[][]): boolean[][] {
  return grid.map((row) => row.slice());
}

function setFunctionModule(
  modules: boolean[][],
  isFunction: boolean[][],
  row: number,
  col: number,
  dark: boolean,
): void {
  modules[row][col] = dark;
  isFunction[row][col] = true;
}

function drawFinderPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  size: number,
  topRow: number,
  leftCol: number,
): void {
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = topRow + dr;
      const c = leftCol + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      if (dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6) {
        const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        setFunctionModule(modules, isFunction, r, c, dist !== 2);
      } else {
        setFunctionModule(modules, isFunction, r, c, false);
      }
    }
  }
}

function drawAlignmentPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  centerRow: number,
  centerCol: number,
): void {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      setFunctionModule(modules, isFunction, centerRow + dr, centerCol + dc, dist !== 1);
    }
  }
}

function drawFormatInfo(
  modules: boolean[][],
  isFunction: boolean[][],
  size: number,
  ecc: QrEccLevel,
  mask: number,
): void {
  const bits = computeFormatBits(ecc, mask);
  const bitAt = (index: number) => ((bits >>> index) & 1) === 1;

  // Salinan 1 (sekitar finder kiri-atas)
  for (let i = 0; i <= 5; i++) {
    setFunctionModule(modules, isFunction, i, 8, bitAt(i));
  }
  setFunctionModule(modules, isFunction, 7, 8, bitAt(6));
  setFunctionModule(modules, isFunction, 8, 8, bitAt(7));
  setFunctionModule(modules, isFunction, 8, 7, bitAt(8));
  for (let i = 9; i <= 14; i++) {
    setFunctionModule(modules, isFunction, 8, 14 - i, bitAt(i));
  }

  // Salinan 2 (kanan-atas & kiri-bawah)
  for (let i = 0; i <= 7; i++) {
    setFunctionModule(modules, isFunction, 8, size - 1 - i, bitAt(i));
  }
  for (let i = 8; i <= 14; i++) {
    setFunctionModule(modules, isFunction, size - 15 + i, 8, bitAt(i));
  }

  // Dark module wajib di (4*V + 9, 8) = (size - 8, 8)
  setFunctionModule(modules, isFunction, size - 8, 8, true);
}

function drawVersionInfo(
  modules: boolean[][],
  isFunction: boolean[][],
  size: number,
  version: number,
): void {
  if (version < 7) return;
  const bits = computeVersionBits(version);
  for (let i = 0; i < 18; i++) {
    const dark = ((bits >>> i) & 1) === 1;
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    setFunctionModule(modules, isFunction, b, a, dark);
    setFunctionModule(modules, isFunction, a, b, dark);
  }
}

function drawFunctionPatterns(
  modules: boolean[][],
  isFunction: boolean[][],
  spec: QrVersionSpec,
  ecc: QrEccLevel,
): void {
  const size = 21 + (spec.version - 1) * 4;

  // 1. Timing patterns
  for (let i = 0; i < size; i++) {
    const dark = i % 2 === 0;
    setFunctionModule(modules, isFunction, 6, i, dark);
    setFunctionModule(modules, isFunction, i, 6, dark);
  }

  // 2. Tiga finder patterns + separator 1 modul
  drawFinderPattern(modules, isFunction, size, 0, 0);
  drawFinderPattern(modules, isFunction, size, 0, size - 7);
  drawFinderPattern(modules, isFunction, size, size - 7, 0);

  // 3. Alignment patterns (Version >= 2)
  const coords = spec.alignmentCoords;
  for (let i = 0; i < coords.length; i++) {
    for (let j = 0; j < coords.length; j++) {
      const overlapsFinder =
        (i === 0 && j === 0) ||
        (i === 0 && j === coords.length - 1) ||
        (i === coords.length - 1 && j === 0);
      if (overlapsFinder) continue;
      drawAlignmentPattern(modules, isFunction, coords[i], coords[j]);
    }
  }

  // 4. Reservasi format info + dark module (sementara dengan mask 0)
  drawFormatInfo(modules, isFunction, size, ecc, 0);

  // 5. Version info untuk Version >= 7
  drawVersionInfo(modules, isFunction, size, spec.version);
}

function placeDataBits(modules: boolean[][], isFunction: boolean[][], bits: boolean[]): void {
  const size = modules.length;
  let bitIdx = 0;
  let upward = true;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) {
      right = 5;
    }
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const col = right - dx;
        if (isFunction[row][col]) continue;
        modules[row][col] = bitIdx < bits.length ? bits[bitIdx] : false;
        bitIdx++;
      }
    }
    upward = !upward;
  }
}

function maskCondition(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function applyMask(
  baseModules: boolean[][],
  isFunction: boolean[][],
  ecc: QrEccLevel,
  mask: number,
): boolean[][] {
  const size = baseModules.length;
  const masked = cloneGrid(baseModules);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!isFunction[r][c] && maskCondition(mask, r, c)) {
        masked[r][c] = !masked[r][c];
      }
    }
  }
  drawFormatInfo(masked, isFunction, size, ecc, mask);
  return masked;
}

function countFinderLikePatterns(line: boolean[]): number {
  let count = 0;
  for (let i = 0; i <= line.length - 11; i++) {
    const a =
      line[i] &&
      !line[i + 1] &&
      line[i + 2] &&
      line[i + 3] &&
      line[i + 4] &&
      !line[i + 5] &&
      line[i + 6] &&
      !line[i + 7] &&
      !line[i + 8] &&
      !line[i + 9] &&
      !line[i + 10];
    const b =
      !line[i] &&
      !line[i + 1] &&
      !line[i + 2] &&
      !line[i + 3] &&
      line[i + 4] &&
      !line[i + 5] &&
      line[i + 6] &&
      line[i + 7] &&
      line[i + 8] &&
      !line[i + 9] &&
      line[i + 10];
    if (a) count++;
    if (b) count++;
  }
  return count;
}

/** Menghitung penalti 4 aturan standar ISO/IEC 18004 Section 7.8.3.1. */
function computePenaltyScore(modules: boolean[][]): number {
  const size = modules.length;
  let penalty = 0;

  // Aturan 1: run berurutan >= 5 modul berwarna sama (baris & kolom)
  for (let r = 0; r < size; r++) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  for (let c = 0; c < size; c++) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Aturan 2: blok 2x2 berwarna sama (+3 per blok)
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const color = modules[r][c];
      if (
        modules[r][c + 1] === color &&
        modules[r + 1][c] === color &&
        modules[r + 1][c + 1] === color
      ) {
        penalty += 3;
      }
    }
  }

  // Aturan 3: pola menyerupai finder (1:1:3:1:1 dengan 4 modul terang di kiri/kanan)
  const colLine = new Array<boolean>(size);
  for (let r = 0; r < size; r++) {
    penalty += countFinderLikePatterns(modules[r]) * 40;
  }
  for (let c = 0; c < size; c++) {
    for (let r = 0; r < size; r++) {
      colLine[r] = modules[r][c];
    }
    penalty += countFinderLikePatterns(colLine) * 40;
  }

  // Aturan 4: keseimbangan rasio modul gelap terhadap 50%
  let darkCount = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) darkCount++;
    }
  }
  const total = size * size;
  const deviation = Math.floor(Math.abs((darkCount * 100) / total - 50) / 5);
  penalty += deviation * 10;

  return penalty;
}

/**
 * Menghasilkan matriks boolean QR Code standar ISO/IEC 18004 (true = modul hitam).
 */
export function generateQrMatrix(text: string, ecc: QrEccLevel = "L"): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const spec = selectVersion(bytes.length, ecc);
  const size = 21 + (spec.version - 1) * 4;

  const dataCodewords = encodeDataCodewords(bytes, spec.ecc[ecc].dataCodewords);
  const finalBits = interleaveBlocks(dataCodewords, spec, ecc);

  const baseModules = createGrid(size);
  const isFunction = createGrid(size);

  drawFunctionPatterns(baseModules, isFunction, spec, ecc);
  placeDataBits(baseModules, isFunction, finalBits);

  let bestMask = 0;
  let bestMatrix: boolean[][] | null = null;
  let bestPenalty = Number.POSITIVE_INFINITY;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = applyMask(baseModules, isFunction, ecc, mask);
    const penalty = computePenaltyScore(candidate);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
      bestMatrix = candidate;
    }
  }

  return bestMatrix ?? applyMask(baseModules, isFunction, ecc, bestMask);
}

/**
 * Mengonversi teks menjadi data SVG `<path d="...">` tunggal yang efisien
 * lengkap dengan quiet zone 4 modul di sekeliling simbol QR.
 */
export function renderQrSvgData(text: string, quietZone = 4, ecc: QrEccLevel = "L"): QrSvgData {
  const margin = Math.max(0, Math.floor(quietZone));
  const matrix = generateQrMatrix(text, ecc);
  const n = matrix.length;
  const segments: string[] = [];

  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!matrix[r][c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < n && matrix[r][c]) {
        c++;
      }
      const runLen = c - start;
      segments.push(`M${start + margin} ${r + margin}h${runLen}v1h-${runLen}z`);
    }
  }

  return {
    size: n + margin * 2,
    path: segments.join(""),
  };
}
