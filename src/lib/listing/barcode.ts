// Barcode ID: "OP" + six digits (spec "Barcode ID"). Unique forever, never reused.
// Provisional format (spec "Assumptions").

export const BARCODE_PREFIX = "OP";
export const BARCODE_MAX_SEQ = 999_999;

export function formatBarcodeId(seq: number): string {
  if (!Number.isInteger(seq) || seq < 1 || seq > BARCODE_MAX_SEQ) {
    throw new Error(`Barcode sequence out of range: ${seq}`);
  }
  return `${BARCODE_PREFIX}${String(seq).padStart(6, "0")}`;
}

export function parseBarcodeId(text: string): number | null {
  const m = /^OP(\d{6})$/.exec(text.trim().toUpperCase());
  if (!m) return null;
  const seq = Number(m[1]);
  return seq >= 1 ? seq : null;
}
