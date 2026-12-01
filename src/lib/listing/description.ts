// Description builder (spec "Description format"). Lines with no data are omitted.
import { itemTypeByKey, type MeasurementField } from "./catalog";
import { formatInches } from "./title";

export interface DescriptionInput {
  isNwt: boolean;
  size?: string | null;
  material?: string | null;
  typeKey?: string | null;
  ptp?: number | string | null;
  waist?: number | string | null;
  hips?: number | string | null;
  length?: number | string | null;
  ringSize?: string | null;
  flaws?: string | null;
  noFlaws?: boolean;
}

const LABELS: Record<Exclude<MeasurementField, "ring">, string> = {
  ptp: "PTP",
  waist: "Waist",
  hips: "Hips",
  length: "Length",
};

function present(v: number | string | null | undefined): v is number | string {
  return v != null && v !== "" && !Number.isNaN(Number(v));
}

export function measurementsLine(i: DescriptionInput): string | null {
  const type = itemTypeByKey(i.typeKey);
  // Show a field only if the type uses it (or the type is unknown, in which case show what exists).
  const fields: readonly MeasurementField[] = type?.measurementFields ?? ["ptp", "waist", "hips", "length", "ring"];
  const bits: string[] = [];
  for (const f of ["ptp", "waist", "hips", "length"] as const) {
    if (fields.includes(f) && present(i[f])) bits.push(`${LABELS[f]} ${formatInches(i[f])}`);
  }
  if (fields.includes("ring") && (i.ringSize ?? "").trim()) bits.push(`Ring size ${(i.ringSize ?? "").trim()}`);
  return bits.length ? `Measurements (inches): ${bits.join(", ")}` : null;
}

export function buildDescription(i: DescriptionInput): string {
  const lines: string[] = [];
  if (i.isNwt) lines.push("Condition: New with tags");
  const size = (i.size ?? "").trim();
  if (size) lines.push(`Size: ${size}`);
  const material = (i.material ?? "").trim();
  if (material) lines.push(`Material: ${material}`);
  const m = measurementsLine(i);
  if (m) lines.push(m);
  const flaws = (i.flaws ?? "").trim();
  if (i.noFlaws) lines.push("Flaws: No flaws noted");
  else if (flaws) lines.push(`Flaws: ${flaws}`);
  return lines.join("\n");
}
