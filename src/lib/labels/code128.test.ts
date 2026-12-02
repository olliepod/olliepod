import { describe, expect, it } from "vitest";
import { BarcodeFormat, BinaryBitmap, Code128Reader, DecodeHintType, HybridBinarizer, RGBLuminanceSource } from "@zxing/library";
import { PATTERNS, QUIET_ZONE_MODULES, barsFor, encodeSymbols, encodeWidths, symbolModules } from "./code128";
import { formatBarcodeId, parseBarcodeId } from "../listing/barcode";

/**
 * Renders bars into a grey-scale image (one byte per pixel, 0 = black) at `px` pixels per module,
 * optionally blurred and noisy, like a scan or a photo of a printed label.
 */
function render(text: string, px: number, opts: { height?: number; blur?: number; noise?: number; seed?: number } = {}) {
  const { symbol } = symbolModules(text);
  const width = Math.round((symbol + 2 * QUIET_ZONE_MODULES) * px);
  const height = opts.height ?? 40;
  const row = new Float64Array(width).fill(255);
  for (const b of barsFor(text)) {
    const x0 = b.x * px;
    const x1 = (b.x + b.w) * px;
    for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
      // Partial coverage at fractional edges, as a printer or camera would give.
      const cover = Math.min(x + 1, x1) - Math.max(x, x0);
      row[x] -= 255 * Math.max(0, Math.min(1, cover));
    }
  }
  let line = row;
  if (opts.blur) {
    const r = opts.blur;
    const out = new Float64Array(width);
    for (let x = 0; x < width; x++) {
      let s = 0;
      let n = 0;
      for (let k = -r; k <= r; k++) {
        const xx = Math.min(width - 1, Math.max(0, x + k));
        s += line[xx];
        n++;
      }
      out[x] = s / n;
    }
    line = out;
  }
  let seed = opts.seed ?? 1;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) - 0.5;
  const lum = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) lum[y * width + x] = Math.max(0, Math.min(255, line[x] + (opts.noise ? rand() * opts.noise : 0)));
  }
  return { lum, width, height };
}

function decode(img: { lum: Uint8ClampedArray; width: number; height: number }): string {
  const source = new RGBLuminanceSource(img.lum, img.width, img.height);
  const bitmap = new BinaryBitmap(new HybridBinarizer(source));
  const hints = new Map([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128]]]);
  return new Code128Reader().decode(bitmap, hints).getText();
}

describe("pattern table", () => {
  it("matches an independent decoder's Code 128 table, all 107 symbols", () => {
    const theirs = (Code128Reader as unknown as { CODE_PATTERNS: number[][] }).CODE_PATTERNS.map((p) => p.join(""));
    expect(PATTERNS).toEqual(theirs);
  });

  it("every symbol is 11 modules wide (Stop is 13)", () => {
    PATTERNS.forEach((p, i) => expect(p.split("").map(Number).reduce((a, b) => a + b, 0)).toBe(i === 106 ? 13 : 11));
  });
});

describe("encodeSymbols", () => {
  it("encodes a barcode ID as Start B, O, P, Code C, three digit pairs, check, Stop", () => {
    // O = 79-32 = 47, P = 48. Check = (104 + 1*47 + 2*48 + 3*99 + 4*0 + 5*0 + 6*1) % 103 = 550 % 103 = 35.
    expect(encodeSymbols("OP000001")).toEqual([104, 47, 48, 99, 0, 0, 1, 35, 106]);
  });

  it("starts in set C for all-digit text, and pairs up digits", () => {
    expect(encodeSymbols("501")).toEqual([104, 21, 16, 17, expect.any(Number), 106]); // 3 digits: B is as short
    expect(encodeSymbols("5011").slice(0, 3)).toEqual([105, 50, 11]);
  });

  it("handles an odd run of digits by sending one digit in set B first", () => {
    const s = encodeSymbols("A12345");
    expect(s.slice(0, 5)).toEqual([104, 33, 17, 99, 23]); // A, "1" in B, Code C, 23, 45
  });

  it("rejects text it cannot encode", () => {
    expect(() => encodeSymbols("")).toThrow();
    expect(() => encodeSymbols("é")).toThrow();
    expect(() => encodeSymbols("a\nb")).toThrow();
  });
});

describe("size on a 2 x 1 inch label", () => {
  it("a barcode ID is 101 modules, 121 with quiet zones: 3 dots a module at 203 dpi is 1.79 in, inside 2 in", () => {
    expect(symbolModules("OP000001")).toEqual({ symbol: 101, withQuietZones: 121 });
    expect((121 * 3) / 203).toBeLessThan(2);
    expect(encodeWidths("OP000001")).toHaveLength(9 * 6 + 1); // 8 symbols x 6 elements + stop's 7
  });
});

describe("round trip: render to an image, decode with an independent decoder", () => {
  const ids = [1, 2, 42, 999, 123456, 999999].map(formatBarcodeId);

  it.each(ids)("%s decodes back exactly, and parses to its sequence", (id) => {
    const text = decode(render(id, 3));
    expect(text).toBe(id);
    expect(parseBarcodeId(text)).toBe(Number(id.slice(2)));
  });

  it.each([
    ["203 dpi thermal, 3 dots a module", 3],
    ["300 dpi printer at the same size (4.43 px a module)", 4.43],
    ["a low-resolution phone photo (2 px a module)", 2],
  ])("decodes at %s", (_label, px) => {
    expect(decode(render("OP000317", px as number))).toBe("OP000317");
  });

  it("decodes a blurred, noisy image, like a quick scan", () => {
    expect(decode(render("OP004821", 3, { blur: 1, noise: 60, seed: 7 }))).toBe("OP004821");
  });

  it.each(["TEST1", "TEST5", "501A", "A12345", "12345678", "OLLIEPOD"])("also round-trips %s", (text) => {
    expect(decode(render(text, 3))).toBe(text);
  });
});
