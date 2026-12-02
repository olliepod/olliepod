// PDFs for printing (spec Phase 2): labels (one 2 x 1 inch page each), the calibration sheet and the
// separator card. Drawn as vectors with pdf-lib, so they print sharp at any printer resolution.
// No database access here; callers pass the pages.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import QRCode from "qrcode";
import { PAGE_H, PAGE_W, POINTS_PER_INCH, shapesFor, type LabelPage } from "./layout";

const BLACK = rgb(0, 0, 0);

function draw(page: PDFPage, font: PDFFont, label: LabelPage) {
  const shapes = shapesFor(label);
  for (const r of shapes.rects) {
    if (r.stroke) page.drawRectangle({ x: r.x, y: r.y, width: r.w, height: r.h, borderColor: BLACK, borderWidth: r.stroke });
    else page.drawRectangle({ x: r.x, y: r.y, width: r.w, height: r.h, color: BLACK });
  }
  for (const t of shapes.texts) {
    let size = t.size;
    // Never let text run off the label.
    while (size > 4 && font.widthOfTextAtSize(t.text, size) > PAGE_W - 8) size -= 0.5;
    const width = font.widthOfTextAtSize(t.text, size);
    page.drawText(t.text, { x: t.cx - width / 2, y: t.baseline, size, font, color: BLACK });
  }
}

/** One page per label, in the order given, each exactly 2 x 1 inches. */
export async function labelsPdf(pages: readonly LabelPage[], title: string): Promise<Uint8Array> {
  if (pages.length === 0) throw new Error("No labels to print.");
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator("OlliePod");
  doc.setProducer("OlliePod");
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  for (const label of pages) draw(doc.addPage([PAGE_W, PAGE_H]), font, label);
  return doc.save();
}

/**
 * Separator card (spec Phase 2 section 4): a US Letter page with a large QR code reading
 * OLLIEPOD:NEXT and the words NEXT ITEM, so the iPhone photo of it is easy to detect.
 */
export async function separatorCardPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle("OlliePod separator card");
  doc.setCreator("OlliePod");
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 8.5 * POINTS_PER_INCH;
  const H = 11 * POINTS_PER_INCH;
  const page = doc.addPage([W, H]);

  const qr = QRCode.create("OLLIEPOD:NEXT", { errorCorrectionLevel: "H" });
  const n = qr.modules.size;
  const quiet = 4; // modules of white around the code
  const size = 6.5 * POINTS_PER_INCH; // QR including its quiet zone
  const cell = size / (n + 2 * quiet);
  const left = (W - size) / 2;
  const top = H - 0.9 * POINTS_PER_INCH; // top edge of the quiet zone
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!qr.modules.get(r, c)) continue;
      // A hair of overlap so neighbouring squares print as one solid area.
      page.drawRectangle({ x: left + (c + quiet) * cell, y: top - (r + quiet + 1) * cell, width: cell + 0.2, height: cell + 0.2, color: BLACK });
    }
  }
  const words = "NEXT ITEM";
  const wordSize = 72;
  const ww = font.widthOfTextAtSize(words, wordSize);
  page.drawText(words, { x: (W - ww) / 2, y: top - size - 1.1 * POINTS_PER_INCH, size: wordSize, font, color: BLACK });
  const hint = "Photograph this card between items. Fill most of the photo with it.";
  const hs = 14;
  page.drawText(hint, { x: (W - font.widthOfTextAtSize(hint, hs)) / 2, y: 0.7 * POINTS_PER_INCH, size: hs, font, color: rgb(0.35, 0.35, 0.35) });
  return doc.save();
}
