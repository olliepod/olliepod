// Verifies the printable PDFs without a printer: page geometry and order, and that the barcodes in the
// actual PDF decode after rasterizing it at the label printer's resolution (Poppler's pdftoppm, as a
// printer driver would), with an independent decoder (ZXing). Raster checks skip if Poppler is missing.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { PNG } from "pngjs";
import jsQR from "jsqr";
import { BarcodeFormat, BinaryBitmap, Code128Reader, DecodeHintType, HybridBinarizer, RGBLuminanceSource } from "@zxing/library";
import { CALIBRATION_SAMPLES, CHROME_PRINT_SETTINGS, PAGE_H, PAGE_W, barcodeSpan, calibrationPages, shapesFor, type LabelPage } from "./layout";
import { labelsPdf, separatorCardPdf } from "./pdf";

const hasPoppler = (() => {
  try {
    execFileSync("pdftoppm", ["-v"], { stdio: "ignore" });
    execFileSync("pdftotext", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

const dir = mkdtempSync(join(tmpdir(), "olliepod-labels-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function writePdf(name: string, bytes: Uint8Array) {
  const p = join(dir, name);
  writeFileSync(p, bytes);
  return p;
}

/** Rasterizes every page at `dpi` (grey) and returns the images in page order. */
function rasterize(pdfPath: string, dpi: number): PNG[] {
  const prefix = join(dir, `r${Math.random().toString(36).slice(2)}`);
  execFileSync("pdftoppm", ["-r", String(dpi), "-gray", "-png", pdfPath, prefix]);
  const base = prefix.split("/").pop()!;
  return readdirSync(dir)
    .filter((f) => f.startsWith(base) && f.endsWith(".png"))
    .sort()
    .map((f) => PNG.sync.read(readFileSync(join(dir, f))));
}

function decodeBarcode(png: PNG): string | null {
  const lum = new Uint8ClampedArray(png.width * png.height);
  for (let i = 0; i < lum.length; i++) lum[i] = png.data[i * 4];
  try {
    const bitmap = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(lum, png.width, png.height)));
    return new Code128Reader().decode(bitmap, new Map([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128]]])).getText();
  } catch {
    return null;
  }
}

function pageTexts(pdfPath: string): string[] {
  const out = execFileSync("pdftotext", ["-layout", pdfPath, "-"]).toString();
  return out.split("\f").map((p) => p.replace(/\s+/g, " ").trim()).filter((p, i, all) => i < all.length - 1 || p !== "");
}

const batch: LabelPage[] = [
  { kind: "item", barcodeId: "OP000001", number: "501" },
  { kind: "item", barcodeId: "OP000002", number: "401" },
  { kind: "hold", stackPosition: 3 },
  { kind: "item", barcodeId: "OP000003", number: "501A" },
  { kind: "item", barcodeId: "OP123456", number: "001" },
];

describe("label layout", () => {
  it("keeps the barcode and both 10-module quiet zones inside the 2 in label", () => {
    for (const id of ["OP000001", "OP999999"]) {
      const s = barcodeSpan(id);
      expect(s.quietLeft).toBeGreaterThanOrEqual(0);
      expect(s.quietRight).toBeLessThanOrEqual(PAGE_W);
      expect(s.right - s.left).toBeCloseTo((101 * 3 * 72) / 203, 5); // 101 modules x 3 dots at 203 dpi
    }
  });

  it("puts the number under the barcode, and nothing else on the label", () => {
    const shapes = shapesFor({ kind: "item", barcodeId: "OP000001", number: "412" });
    expect(shapes.texts).toEqual([expect.objectContaining({ text: "412" })]);
    const lowestBar = Math.min(...shapes.rects.map((r) => r.y));
    expect(shapes.texts[0].baseline + shapes.texts[0].size * 0.75).toBeLessThan(lowestBar);
  });

  it("draws the calibration ruler at true scale: the 0 and 1 in ticks are 72 pt apart", () => {
    const ruler = shapesFor(calibrationPages()[0]);
    const zero = ruler.texts.find((t) => t.text === "0 in")!;
    const one = ruler.texts.find((t) => t.text === "1 in")!;
    expect(one.cx - zero.cx).toBeCloseTo(72, 6);
  });
});

describe("labels PDF", () => {
  it("has one page per item, HOLD included, each exactly 2 x 1 in", async () => {
    const doc = await PDFDocument.load(await labelsPdf(batch, "Test batch"));
    expect(doc.getPageCount()).toBe(5);
    for (const p of doc.getPages()) expect(p.getSize()).toEqual({ width: PAGE_W, height: PAGE_H });
    expect(doc.getTitle()).toBe("Test batch");
  });

  it("refuses an empty print job", async () => {
    await expect(labelsPdf([], "x")).rejects.toThrow("No labels");
  });

  it.skipIf(!hasPoppler)("prints the pages in stack order: numbers and HOLD as written", async () => {
    const path = writePdf("batch.pdf", await labelsPdf(batch, "Test batch"));
    expect(pageTexts(path)).toEqual(["501", "401", "HOLD stack #3", "501A", "001"]);
    const info = execFileSync("pdfinfo", [path]).toString();
    expect(info).toMatch(/Page size:\s+144 x 72 pts/);
  });

  it.skipIf(!hasPoppler)("every barcode in the real PDF decodes after rasterizing at 203 dpi, in stack order", async () => {
    const path = writePdf("batch203.pdf", await labelsPdf(batch, "Test batch"));
    const images = rasterize(path, 203);
    expect(images.map((i) => [i.width, i.height])[0]).toEqual([406, 203]); // 2 x 1 in at 203 dpi
    expect(images.map(decodeBarcode)).toEqual(["OP000001", "OP000002", null, "OP000003", "OP123456"]);
  });

  it.skipIf(!hasPoppler)("also decodes when printed at 300 dpi", async () => {
    const path = writePdf("batch300.pdf", await labelsPdf(batch.slice(0, 2), "Test"));
    expect(rasterize(path, 300).map(decodeBarcode)).toEqual(["OP000001", "OP000002"]);
  });
});

describe("calibration PDF", () => {
  it.skipIf(!hasPoppler)("has the ruler page with the Chrome print settings, then five sample labels that scan", async () => {
    const path = writePdf("cal.pdf", await labelsPdf(calibrationPages(), "Calibration"));
    const texts = pageTexts(path);
    expect(texts).toHaveLength(6);
    for (const s of CHROME_PRINT_SETTINGS) expect(texts[0]).toContain(s);
    expect(texts.slice(1)).toEqual(CALIBRATION_SAMPLES.map((s) => s.number));
    expect(rasterize(path, 203).map(decodeBarcode)).toEqual([null, "TEST1", "TEST2", "TEST3", "TEST4", "TEST5"]);
  });
});

describe("separator card PDF", () => {
  it("is one US Letter page", async () => {
    const doc = await PDFDocument.load(await separatorCardPdf());
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPages()[0].getSize()).toEqual({ width: 612, height: 792 });
  });

  it.skipIf(!hasPoppler)("its QR code reads OLLIEPOD:NEXT with the app's own detector, even rendered small", async () => {
    const path = writePdf("sep.pdf", await separatorCardPdf());
    // 40 dpi: the whole page is 340 x 440 px, about what the card fills in a phone photo shrunk for detection.
    for (const dpi of [40, 100]) {
      const [png] = rasterize(path, dpi);
      const code = jsQR(new Uint8ClampedArray(png.data), png.width, png.height, { inversionAttempts: "dontInvert" });
      expect(code?.data).toBe("OLLIEPOD:NEXT");
    }
    expect(pageTexts(path)[0]).toContain("NEXT ITEM");
  });
});
