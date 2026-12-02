"use server";

import { lookupScan, type ScanResult } from "@/lib/labels/server";

export async function lookupScanAction(raw: string): Promise<ScanResult> {
  return lookupScan(String(raw).slice(0, 200));
}
