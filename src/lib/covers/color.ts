// Rough colour check (spec Phase 6: score colour accuracy). Compares the average colour of the
// garment area in the original cover photo with the generated cover, in CIELAB, as Delta E (CIE76).
// Rough on purpose: it catches a garment that came back a different colour, not a fine shade.
// Ollie's eyes still judge print and detail.
import sharp from "sharp";

/** The cream background from Ollie's prompt, ignored in the generated image. */
export const CREAM = { r: 0xf5, g: 0xf0, b: 0xe8 };

type Lab = [number, number, number];

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

export function rgbToLab(r: number, g: number, b: number): Lab {
  const [R, G, B] = [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)];
  // sRGB D65 -> XYZ, normalised by the D65 white point.
  const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (t * 24389) / 27 / 116 + 16 / 116);
  const [fx, fy, fz] = [f(x), f(y), f(z)];
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function deltaE(a: Lab, b: Lab): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

const CREAM_LAB = rgbToLab(CREAM.r, CREAM.g, CREAM.b);

/** Average Lab of the central area (where the garment is), skipping near-cream pixels if asked. */
async function centralLab(image: Buffer, skipCream: boolean): Promise<Lab | null> {
  const meta = await sharp(image).metadata();
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  if (!w || !h) return null;
  const region = { left: Math.round(w * 0.3), top: Math.round(h * 0.25), width: Math.round(w * 0.4), height: Math.round(h * 0.5) };
  const { data, info } = await sharp(image).rotate().extract(region).resize(48, 48, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let n = 0;
  const sum: Lab = [0, 0, 0];
  for (let i = 0; i < data.length; i += info.channels) {
    const lab = rgbToLab(data[i], data[i + 1], data[i + 2]);
    if (skipCream && deltaE(lab, CREAM_LAB) < 6) continue;
    sum[0] += lab[0];
    sum[1] += lab[1];
    sum[2] += lab[2];
    n++;
  }
  return n < 50 ? null : [sum[0] / n, sum[1] / n, sum[2] / n];
}

/** Delta E between the garment colour in the original and in the generated cover; null if it cannot tell. */
export async function coverColorDeltaE(original: Buffer, generated: Buffer): Promise<number | null> {
  const [a, b] = await Promise.all([centralLab(original, false), centralLab(generated, true)]);
  return a && b ? Math.round(deltaE(a, b) * 10) / 10 : null;
}

/** Plain words for the colour check. */
export function colorVerdict(d: number | null): "close" | "check" | "shifted" | "unknown" {
  if (d == null) return "unknown";
  if (d < 10) return "close";
  if (d < 20) return "check";
  return "shifted";
}
