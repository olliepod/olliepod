// Code 128 barcode encoder (spec Phase 2: "Code 128 barcode of the barcode ID"). Pure, no
// dependencies, used for both the on-screen SVG and the PDF so they are identical.
//
// Letters use code set B; runs of digits switch to code set C (two digits per symbol), which keeps
// "OP000001" short: Start B, O, P, Code C, 00, 00, 01, check, Stop = 101 modules plus quiet zones.
// The pattern table is checked against an independent decoder's table in code128.test.ts, and every
// encoding is decoded back from a rendered image there too.

/** Bar/space widths in modules for symbol values 0-106 (106 = Stop, 13 modules). Bars first. */
export const PATTERNS: readonly string[] = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];

const START_B = 104;
const START_C = 105;
const CODE_B = 100; // switch to set B (from C)
const CODE_C = 99; // switch to set C (from B)
const STOP = 106;

/** Quiet zone each side, in modules. The standard asks for at least 10. */
export const QUIET_ZONE_MODULES = 10;

const isDigit = (c: string) => c >= "0" && c <= "9";

function digitRun(text: string, from: number): number {
  let n = 0;
  while (from + n < text.length && isDigit(text[from + n])) n++;
  return n;
}

/**
 * Symbol values for `text`, including start, check symbol and stop. Accepts printable ASCII
 * (32-126). Uses set C for runs of 4+ digits (or 2+ digits at the start or end, all even), else B.
 */
export function encodeSymbols(text: string): number[] {
  if (text.length === 0) throw new Error("Nothing to encode.");
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code < 32 || code > 126) throw new Error(`Code 128 cannot encode ${JSON.stringify(ch)} here.`);
  }

  const symbols: number[] = [];
  let set: "B" | "C";
  let i = 0;
  const lead = digitRun(text, 0);
  if (lead >= 4 || (lead === text.length && lead >= 2 && lead % 2 === 0)) {
    set = "C";
    symbols.push(START_C);
  } else {
    set = "B";
    symbols.push(START_B);
  }

  while (i < text.length) {
    if (set === "C") {
      const run = digitRun(text, i);
      if (run >= 2) {
        symbols.push(Number(text.slice(i, i + 2)));
        i += 2;
        continue;
      }
      symbols.push(CODE_B);
      set = "B";
      continue;
    }
    // Set B: a run of 4+ digits is shorter in set C.
    const run = digitRun(text, i);
    if (run >= 4) {
      if (run % 2 === 1) {
        // Odd run: send one digit in B so the rest pairs up in C.
        symbols.push(text.charCodeAt(i) - 32);
        i++;
      }
      symbols.push(CODE_C);
      set = "C";
      continue;
    }
    symbols.push(text.charCodeAt(i) - 32);
    i++;
  }

  // Check symbol: start value + sum of (position x value), mod 103.
  let sum = symbols[0];
  for (let k = 1; k < symbols.length; k++) sum += k * symbols[k];
  symbols.push(sum % 103);
  symbols.push(STOP);
  return symbols;
}

/** Alternating bar/space widths in modules for the whole symbol (no quiet zones). Starts with a bar. */
export function encodeWidths(text: string): number[] {
  return encodeSymbols(text).flatMap((v) => PATTERNS[v].split("").map(Number));
}

/** Total width in modules, without and with quiet zones. */
export function symbolModules(text: string): { symbol: number; withQuietZones: number } {
  const symbol = encodeWidths(text).reduce((a, b) => a + b, 0);
  return { symbol, withQuietZones: symbol + 2 * QUIET_ZONE_MODULES };
}

export interface Bar {
  /** Left edge, in modules from the left edge of the quiet zone. */
  x: number;
  /** Width in modules. */
  w: number;
}

/** The dark bars, positioned in modules from the outer left edge (quiet zone included). */
export function barsFor(text: string): Bar[] {
  const bars: Bar[] = [];
  let x = QUIET_ZONE_MODULES;
  encodeWidths(text).forEach((w, idx) => {
    if (idx % 2 === 0) bars.push({ x, w });
    x += w;
  });
  return bars;
}
