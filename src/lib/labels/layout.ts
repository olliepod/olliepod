// Label geometry (spec Phase 2): one 2 x 1 inch label per page. Pure. Both the on-screen SVG and the
// PDF are drawn from these shapes, so what Ollie sees is what prints.
//
// Coordinates are PDF points (72 per inch) with the origin at the BOTTOM-LEFT, as in PDF.
// The SVG flips them (see toSvgY).
import { barsFor, symbolModules } from "./code128";

export const POINTS_PER_INCH = 72;
export const PAGE_W = 2 * POINTS_PER_INCH; // 144 pt = 2 in
export const PAGE_H = 1 * POINTS_PER_INCH; // 72 pt = 1 in

/** Thermal label printers print at 203 dots per inch. */
export const PRINTER_DPI = 203;
/** Narrow bar = 3 printer dots, so every bar edge falls on a whole dot at 203 dpi. */
export const DOTS_PER_MODULE = 3;
export const MODULE_PT = (DOTS_PER_MODULE * POINTS_PER_INCH) / PRINTER_DPI;

const dotsToPt = (dots: number) => (dots * POINTS_PER_INCH) / PRINTER_DPI;
const PAGE_DOTS = 2 * PRINTER_DPI;

// 0.11 in clear above the bars: thermal printers can drift about 1 mm from label to label.
export const BAR_BOTTOM = 30;
export const BAR_TOP = 64;
export const NUMBER_BASELINE = 7;
export const NUMBER_SIZE = 26;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Outline only (ruler frame); default is filled. */
  stroke?: number;
}

export interface Text {
  text: string;
  /** Centre of the text, horizontally. */
  cx: number;
  baseline: number;
  size: number;
}

export interface Shapes {
  rects: Rect[];
  texts: Text[];
}

export type LabelPage =
  | { kind: "item"; barcodeId: string; number: string }
  /** A gap in the stack: HOLD (not approved) or SOLD (sold since), so labels line up with the pile. */
  | { kind: "hold"; stackPosition: number; word?: "HOLD" | "SOLD" }
  | { kind: "sample"; code: string; number: string }
  | { kind: "ruler"; lines: string[] };

/** Bars for `code`, centred on the page and snapped to whole printer dots. */
export function barcodeRects(code: string): Rect[] {
  const { withQuietZones } = symbolModules(code);
  let moduleDots = DOTS_PER_MODULE;
  // Anything wider than the page (never a barcode ID) gets narrower bars rather than being cut off.
  while (moduleDots > 1 && withQuietZones * moduleDots > PAGE_DOTS) moduleDots--;
  const left = Math.round((PAGE_DOTS - withQuietZones * moduleDots) / 2);
  return barsFor(code).map((b) => ({
    x: dotsToPt(left + b.x * moduleDots),
    y: BAR_BOTTOM,
    w: dotsToPt(b.w * moduleDots),
    h: BAR_TOP - BAR_BOTTOM,
  }));
}

/** The left and right edges of the barcode including its quiet zones, for checks. */
export function barcodeSpan(code: string): { left: number; right: number; quietLeft: number; quietRight: number } {
  const rects = barcodeRects(code);
  const moduleWidth = Math.min(...rects.map((r) => r.w)); // narrowest bar = one module
  const left = rects[0].x;
  const right = rects[rects.length - 1].x + rects[rects.length - 1].w;
  return { left, right, quietLeft: left - 10 * moduleWidth, quietRight: right + 10 * moduleWidth };
}

const RULER_INCHES = 1.5;

export function shapesFor(page: LabelPage): Shapes {
  switch (page.kind) {
    case "item":
      return { rects: barcodeRects(page.barcodeId), texts: [{ text: page.number, cx: PAGE_W / 2, baseline: NUMBER_BASELINE, size: NUMBER_SIZE }] };
    case "sample":
      return { rects: barcodeRects(page.code), texts: [{ text: page.number, cx: PAGE_W / 2, baseline: NUMBER_BASELINE, size: NUMBER_SIZE }] };
    case "hold":
      return {
        rects: [],
        texts: [
          { text: page.word ?? "HOLD", cx: PAGE_W / 2, baseline: 30, size: 34 },
          { text: `stack #${page.stackPosition}`, cx: PAGE_W / 2, baseline: 10, size: 13 },
        ],
      };
    case "ruler": {
      // A frame 0.05 in inside the label edge shows a shift or a cut-off edge at a glance; the ruler
      // (ticks every 0.1 in) shows the scale: hold a real ruler against it.
      const inset = 0.05 * POINTS_PER_INCH;
      const rects: Rect[] = [{ x: inset, y: inset, w: PAGE_W - 2 * inset, h: PAGE_H - 2 * inset, stroke: 0.5 }];
      const x0 = (PAGE_W - RULER_INCHES * POINTS_PER_INCH) / 2;
      const base = 40;
      rects.push({ x: x0, y: base, w: RULER_INCHES * POINTS_PER_INCH, h: 0.6 });
      const texts: Text[] = [];
      for (let i = 0; i <= RULER_INCHES * 10; i++) {
        const x = x0 + (i * POINTS_PER_INCH) / 10;
        const tall = i % 10 === 0 ? 10 : i % 5 === 0 ? 7 : 4;
        rects.push({ x: x - 0.3, y: base, w: 0.6, h: tall });
        if (i % 5 === 0) texts.push({ text: i % 10 === 0 ? `${i / 10} in` : `${i / 10}`, cx: x, baseline: base + 12, size: 5 });
      }
      page.lines.forEach((line, n) => texts.push({ text: line, cx: PAGE_W / 2, baseline: 28 - n * 7.5, size: 5.2 }));
      return { rects, texts };
    }
  }
}

/** PDF y (from the bottom) to SVG y (from the top) for a shape `h` tall. */
export function toSvgY(y: number, h = 0): number {
  return PAGE_H - y - h;
}

// ---------------------------------------------------------------------------
// Calibration (spec Phase 2 section 3)
// ---------------------------------------------------------------------------

/** Chrome's print settings for these labels, shown on the screen and printed on the ruler page. */
export const CHROME_PRINT_SETTINGS = [
  "Paper size: 2 x 1 in (custom)",
  "Margins: None",
  "Scale: 100% (Actual size)",
  "Background graphics: on",
] as const;

/** Calibration codes are not barcode IDs, so they can never match a real item. */
export const CALIBRATION_SAMPLES = [
  { code: "TEST1", number: "501" },
  { code: "TEST2", number: "412A" },
  { code: "TEST3", number: "001" },
  { code: "TEST4", number: "999" },
  { code: "TEST5", number: "250" },
] as const;

export function calibrationPages(): LabelPage[] {
  return [
    { kind: "ruler", lines: ["OlliePod calibration: Chrome print settings", CHROME_PRINT_SETTINGS.slice(0, 2).join(" · "), CHROME_PRINT_SETTINGS.slice(2).join(" · ")] },
    ...CALIBRATION_SAMPLES.map((s) => ({ kind: "sample" as const, code: s.code, number: s.number })),
  ];
}

/** "TEST3" -> 3 when the scanned text is a calibration label. */
export function calibrationSampleNumber(text: string): number | null {
  const m = /^TEST([1-5])$/.exec(text.trim().toUpperCase());
  return m ? Number(m[1]) : null;
}
