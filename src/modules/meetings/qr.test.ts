import { describe, expect, it } from "vitest";
import { generateQrMatrix, renderQrSvgData } from "./qr";

const EXPECTED_FINDER_7X7: readonly (readonly boolean[])[] = [
  [true, true, true, true, true, true, true],
  [true, false, false, false, false, false, true],
  [true, false, true, true, true, false, true],
  [true, false, true, true, true, false, true],
  [true, false, true, true, true, false, true],
  [true, false, false, false, false, false, true],
  [true, true, true, true, true, true, true],
];

function assertFinderAt(matrix: boolean[][], topRow: number, leftCol: number): void {
  for (let dr = 0; dr < 7; dr++) {
    for (let dc = 0; dc < 7; dc++) {
      expect(matrix[topRow + dr][leftCol + dc]).toBe(EXPECTED_FINDER_7X7[dr][dc]);
    }
  }
}

function readFormatCopies(matrix: boolean[][]): { copy1: number; copy2: number } {
  const size = matrix.length;
  let copy1 = 0;
  let copy2 = 0;

  const coords1: Array<[number, number]> = [
    [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
    [7, 8], [8, 8], [8, 7],
    [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  ];
  const coords2: Array<[number, number]> = [
    [8, size - 1], [8, size - 2], [8, size - 3], [8, size - 4],
    [8, size - 5], [8, size - 6], [8, size - 7], [8, size - 8],
    [size - 7, 8], [size - 6, 8], [size - 5, 8], [size - 4, 8],
    [size - 3, 8], [size - 2, 8], [size - 1, 8],
  ];

  for (let i = 0; i < 15; i++) {
    if (matrix[coords1[i][0]][coords1[i][1]]) copy1 |= 1 << i;
    if (matrix[coords2[i][0]][coords2[i][1]]) copy2 |= 1 << i;
  }
  return { copy1, copy2 };
}

function isValidFormatBch(formatBits: number): boolean {
  const unmasked = formatBits ^ 0x5412;
  let rem = unmasked;
  for (let i = 4; i >= 0; i--) {
    if (rem & (1 << (i + 10))) {
      rem ^= 0x537 << i;
    }
  }
  return rem === 0;
}

function maskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

/** Decoder independen ISO/IEC 18004 Byte mode (V1..V5 single-block ECC L) untuk uji round-trip. */
function decodeSingleBlockLevelL(matrix: boolean[][]): string {
  const size = matrix.length;
  const version = (size - 21) / 4 + 1;
  const { copy1 } = readFormatCopies(matrix);
  const unmaskedFormat = copy1 ^ 0x5412;
  const eccBits = (unmaskedFormat >>> 13) & 0b11;
  const mask = (unmaskedFormat >>> 10) & 0b111;
  expect(eccBits).toBe(0b01); // Level L

  const isFunc = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  for (let i = 0; i < size; i++) {
    isFunc[6][i] = true;
    isFunc[i][6] = true;
  }
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) isFunc[r][c] = true;
  }
  for (let r = 0; r < 9; r++) {
    for (let c = size - 8; c < size; c++) isFunc[r][c] = true;
  }
  for (let r = size - 8; r < size; r++) {
    for (let c = 0; c < 9; c++) isFunc[r][c] = true;
  }
  if (version >= 2 && version <= 6) {
    const center = 18 + (version - 2) * 4;
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) isFunc[center + dr][center + dc] = true;
    }
  }

  const bits: number[] = [];
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (isFunc[r][c]) continue;
        const raw = matrix[r][c] !== maskBit(mask, r, c);
        bits.push(raw ? 1 : 0);
      }
    }
    upward = !upward;
  }

  let cursor = 0;
  const readInt = (len: number) => {
    let val = 0;
    for (let i = 0; i < len; i++) val = (val << 1) | bits[cursor++];
    return val;
  };

  expect(readInt(4)).toBe(0b0100); // Byte mode
  const byteLen = readInt(8);
  const out = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) out[i] = readInt(8);
  return new TextDecoder().decode(out);
}

describe("ISO/IEC 18004 pure TypeScript QR Code generator", () => {
  it("menghasilkan ukuran matriks 21 + (version - 1) * 4 untuk teks pendek dan URL panjang", () => {
    const shortMatrix = generateQrMatrix("K9P4M2"); // 6 byte -> Version 1 (21x21)
    expect(shortMatrix.length).toBe(21);
    expect(shortMatrix.every((row) => row.length === 21)).toBe(true);

    const checkinUrl = "https://ilits-2028.vercel.app/workspace/meetings?checkin=K9P4M2"; // 63 byte -> Version 4-L (33x33)
    const urlMatrix = generateQrMatrix(checkinUrl);
    expect(urlMatrix.length).toBe(21 + (4 - 1) * 4);
    expect(urlMatrix.every((row) => row.length === 33)).toBe(true);

    // URL panjang ~115 karakter -> Version 6-L (41x41)
    const longUrl =
      "https://ilits-2028-staging-preview.vercel.app/workspace/meetings?checkin=AB34CD&source=pleno-pusat-ilits-2028-v2";
    const longMatrix = generateQrMatrix(longUrl);
    expect(longMatrix.length).toBe(21 + (6 - 1) * 4);
    expect(longMatrix.every((row) => row.length === 41)).toBe(true);
  });

  it("menggambar pola finder 7x7, separator, timing, dark module, dan format BCH valid di semua sudut", () => {
    const samples = [
      "AB34CD",
      "https://ilits-2028.vercel.app/workspace/meetings?checkin=K9P4M2",
      "https://ilits-2028.vercel.app/workspace/meetings?checkin=Z8X7W6&unit=pusat-eksekutif-bph-2028",
    ];

    for (const sample of samples) {
      const matrix = generateQrMatrix(sample);
      const size = matrix.length;

      // Tiga finder pattern 7x7: kiri-atas, kanan-atas, kiri-bawah
      assertFinderAt(matrix, 0, 0);
      assertFinderAt(matrix, 0, size - 7);
      assertFinderAt(matrix, size - 7, 0);

      // Separator putih 1 modul di sekeliling ketiga finder
      for (let i = 0; i < 8; i++) {
        expect(matrix[7][i]).toBe(false);
        expect(matrix[i][7]).toBe(false);
        expect(matrix[7][size - 1 - i]).toBe(false);
        expect(matrix[i][size - 8]).toBe(false);
        expect(matrix[size - 8][i]).toBe(false);
        expect(matrix[size - 1 - i][7]).toBe(false);
      }

      // Timing patterns pada baris 6 & kolom 6
      for (let i = 8; i < size - 8; i++) {
        expect(matrix[6][i]).toBe(i % 2 === 0);
        expect(matrix[i][6]).toBe(i % 2 === 0);
      }

      // Dark module wajib di (size - 8, 8)
      expect(matrix[size - 8][8]).toBe(true);

      // Format info 15-bit identik di kedua salinan dan lolos verifikasi BCH(15, 5)
      const { copy1, copy2 } = readFormatCopies(matrix);
      expect(copy1).toBe(copy2);
      expect(isValidFormatBch(copy1)).toBe(true);
    }
  });

  it("menggambar alignment pattern 5x5 dan lolos round-trip decode Byte mode", () => {
    const url = "https://ilits-2028.vercel.app/workspace/meetings?checkin=K9P4M2";
    const matrix = generateQrMatrix(url);

    // Version 4 memiliki alignment center di (26, 26)
    const center = 26;
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dist = Math.max(Math.abs(dr), Math.abs(dc));
        expect(matrix[center + dr][center + dc]).toBe(dist !== 1);
      }
    }

    expect(decodeSingleBlockLevelL(matrix)).toBe(url);
    expect(decodeSingleBlockLevelL(generateQrMatrix("K9P4M2"))).toBe("K9P4M2");
  });

  it("menghasilkan output renderQrSvgData non-kosong, deterministik, dan memiliki quiet zone 4 modul", () => {
    const url = "https://ilits-2028.vercel.app/workspace/meetings?checkin=K9P4M2";
    const first = renderQrSvgData(url);
    const second = renderQrSvgData(url);
    const matrix = generateQrMatrix(url);

    expect(first.size).toBe(matrix.length + 8);
    expect(first.path.length).toBeGreaterThan(100);
    expect(first.path).toBe(second.path);
    expect(first.size).toBe(second.size);
    expect(first.path).toMatch(/^(M\d+ \d+h\d+v1h-\d+z)+$/);
  });
});
