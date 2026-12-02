// Browser-only photo preparation for batch intake (spec Phase 1 section 2):
// read capture time, convert HEIC to JPEG, resize to ~2048 px, detect separator cards.
// Never import this from server code.

export const SEPARATOR_TEXT = "OLLIEPOD:NEXT";
export const MAX_SIDE = 2048;
/** Keep in step with MAX_PHOTO_BYTES on the server (4 MB), with a little room to spare. */
export const MAX_BYTES = 3_800_000;
const QR_SIDE = 1280;

export interface ProcessedPhoto {
  blob: Blob;
  width: number;
  height: number;
  capturedAt: Date | null;
  isSeparator: boolean;
}

/** Stable per-file key so a re-selected or retried file is recognised (resume). */
export function clientKeyFor(file: File): string {
  return `${file.name}|${file.size}|${file.lastModified}`;
}

function isHeic(file: File): boolean {
  return /heic|heif/i.test(file.type) || /\.(heic|heif)$/i.test(file.name);
}

async function readCaptureTime(file: File): Promise<Date | null> {
  try {
    const exifr = (await import("exifr")).default;
    const tags = await exifr.parse(file, { pick: ["DateTimeOriginal", "CreateDate"] });
    const d = tags?.DateTimeOriginal ?? tags?.CreateDate;
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
  } catch {
    return null;
  }
}

async function decode(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch (firstError) {
    if (!isHeic(file)) throw firstError;
    // Chrome on a laptop cannot decode HEIC; convert it first. iPhone Safari rarely gets here.
    const heic2any = (await import("heic2any")).default;
    const out = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.9 });
    const jpeg = Array.isArray(out) ? out[0] : out;
    return createImageBitmap(jpeg, { imageOrientation: "from-image" });
  }
}

function drawScaled(bitmap: ImageBitmap, maxSide: number): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot process photos.");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode the photo."))), "image/jpeg", quality));
}

async function detectSeparator(bitmap: ImageBitmap): Promise<boolean> {
  try {
    const jsQR = (await import("jsqr")).default;
    const canvas = drawScaled(bitmap, QR_SIDE);
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
    return code?.data?.trim() === SEPARATOR_TEXT;
  } catch {
    return false;
  }
}

export async function processPhoto(file: File): Promise<ProcessedPhoto> {
  const capturedAt = await readCaptureTime(file);
  const bitmap = await decode(file);
  try {
    const isSeparator = await detectSeparator(bitmap);
    // A separator card only needs to be recognisable, so keep it small.
    let canvas = drawScaled(bitmap, isSeparator ? 800 : MAX_SIDE);
    let blob = await toJpeg(canvas, 0.85);
    // Stay under the app's upload limit: lower the quality, then the size, for very detailed photos.
    for (const quality of [0.7, 0.55]) {
      if (blob.size <= MAX_BYTES) break;
      blob = await toJpeg(canvas, quality);
    }
    if (blob.size > MAX_BYTES) {
      canvas = drawScaled(bitmap, 1400);
      blob = await toJpeg(canvas, 0.7);
    }
    return { blob, width: canvas.width, height: canvas.height, capturedAt, isSeparator };
  } finally {
    bitmap.close();
  }
}
