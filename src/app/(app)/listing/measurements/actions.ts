"use server";

import { ZodError } from "zod";
import { applyMeasurements, numberForBarcode, previewMeasurements } from "@/lib/listing/measureServer";
import type { PreviewRow } from "@/lib/listing/measure";

export type PreviewResult = { ok: true; rows: PreviewRow[] } | { ok: false; error: string };
export type ApplyResult = { ok: true; updated: number } | { ok: false; error: string };

export async function previewAction(text: string): Promise<PreviewResult> {
  if (!text.trim()) return { ok: false, error: "Type or dictate some measurements first." };
  try {
    return { ok: true, rows: await previewMeasurements(text) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not read the notes." };
  }
}

export async function applyAction(rows: { itemId: string; fields: PreviewRow["fields"] }[]): Promise<ApplyResult> {
  try {
    return { ok: true, ...(await applyMeasurements(rows)) };
  } catch (e) {
    return { ok: false, error: e instanceof ZodError ? "Some values are not allowed." : e instanceof Error ? e.message : "Could not save." };
  }
}

export async function barcodeToNumberAction(text: string): Promise<string | null> {
  return numberForBarcode(text);
}
