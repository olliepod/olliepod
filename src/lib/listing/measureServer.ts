import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSettings } from "./server";
import { parseBarcodeId } from "./barcode";
import { buildDescription } from "./description";
import { buildTitle } from "./title";
import { MEASURE_SYSTEM_PROMPT, MeasurementParseSchema, buildPreview, normalizeNumber, type MeasurementEntry, type PreviewItem, type PreviewRow } from "./measure";

export interface MeasureClient {
  messages: {
    parse: (params: Anthropic.MessageCreateParamsNonStreaming & { output_config: unknown }) => Promise<{
      parsed_output: { entries: MeasurementEntry[] } | null;
      stop_reason: string | null;
    }>;
  };
}

function defaultClient(): MeasureClient {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set. Add it in Vercel.");
  return new Anthropic() as unknown as MeasureClient;
}

const MAX_TEXT = 8000;

export async function parseMeasurementText(text: string, model: string, client: MeasureClient = defaultClient()): Promise<MeasurementEntry[]> {
  const res = await client.messages.parse({
    model,
    max_tokens: 4000,
    system: MEASURE_SYSTEM_PROMPT,
    messages: [{ role: "user", content: text.slice(0, MAX_TEXT) }],
    output_config: { format: zodOutputFormat(MeasurementParseSchema) },
  });
  if (res.stop_reason === "refusal") throw new Error("The AI declined to read these notes.");
  if (res.stop_reason === "max_tokens") throw new Error("The notes were too long. Try a smaller batch.");
  if (!res.parsed_output) throw new Error("The AI answer could not be understood.");
  return res.parsed_output.entries;
}

const num = (d: { toString(): string } | null) => (d == null ? null : Number(d.toString()));

/** Numbered items that have not sold or been deleted: the only ones measurements can match. */
async function liveItemsByNumber(numbers: string[]): Promise<PreviewItem[]> {
  if (numbers.length === 0) return [];
  const rows = await prisma.wnItem.findMany({
    where: { displayNumber: { in: numbers }, status: { notIn: ["SOLD", "DELETED", "DRAFT", "APPROVED"] } },
  });
  return rows.map((r) => ({
    id: r.id,
    displayNumber: r.displayNumber!,
    typeKey: r.typeKey,
    title: r.title,
    isNwt: r.isNwt,
    brand: r.brand,
    sizeDisplay: r.sizeDisplay,
    descPhrase: r.descPhrase,
    material: r.material,
    flaws: r.flaws,
    noFlaws: r.noFlaws,
    ptp: num(r.ptp),
    waist: num(r.waist),
    hips: num(r.hips),
    length: num(r.length),
    ringSize: r.ringSize,
  }));
}

export async function previewMeasurements(text: string, client?: MeasureClient): Promise<PreviewRow[]> {
  const settings = await getSettings();
  const entries = await parseMeasurementText(text, settings.aiModel, client);
  const numbers = [...new Set(entries.map((e) => normalizeNumber(e.item_number)).filter((n): n is string => !!n))];
  const [items, numberedCount] = await Promise.all([
    liveItemsByNumber(numbers),
    prisma.wnItem.count({ where: { displayNumber: { not: null }, status: { notIn: ["SOLD", "DELETED", "DRAFT", "APPROVED"] } } }),
  ]);
  return buildPreview(entries, items, { titleMax: settings.titleMaxLength, brandUppercase: settings.brandUppercase, anyNumbered: numberedCount > 0 });
}

const FieldsSchema = z.object({
  ptp: z.number().gt(0).lte(100).optional(),
  waist: z.number().gt(0).lte(100).optional(),
  hips: z.number().gt(0).lte(100).optional(),
  length: z.number().gt(0).lte(100).optional(),
  ringSize: z.string().max(20).optional(),
});
const ApplySchema = z.array(z.object({ itemId: z.string().min(1), fields: FieldsSchema })).max(500);

/**
 * Writes confirmed measurements. Titles and descriptions are rebuilt here from the stored item,
 * never taken from the browser. Items already on Whatnot are marked "needs update"; the push screen sends the change (and retries it if Whatnot refuses an edit during a live show).
 */
export async function applyMeasurements(rawRows: unknown): Promise<{ updated: number }> {
  const rows = ApplySchema.parse(rawRows);
  const settings = await getSettings();
  const merged = new Map<string, z.infer<typeof FieldsSchema>>();
  for (const r of rows) merged.set(r.itemId, { ...merged.get(r.itemId), ...r.fields });

  let updated = 0;
  await prisma.$transaction(async (tx) => {
    for (const [itemId, fields] of merged) {
      const item = await tx.wnItem.findUnique({ where: { id: itemId } });
      if (!item || !item.displayNumber || ["SOLD", "DELETED", "DRAFT", "APPROVED"].includes(item.status)) continue;
      const next = {
        ptp: fields.ptp ?? num(item.ptp),
        waist: fields.waist ?? num(item.waist),
        hips: fields.hips ?? num(item.hips),
        length: fields.length ?? num(item.length),
        ringSize: fields.ringSize ?? item.ringSize,
      };
      const title = buildTitle({
        number: item.displayNumber,
        isNwt: item.isNwt,
        brand: item.brand,
        size: item.sizeDisplay,
        ptp: next.ptp,
        descPhrase: item.descPhrase,
        brandUppercase: settings.brandUppercase,
        maxLength: settings.titleMaxLength,
      }).title;
      const description = buildDescription({
        isNwt: item.isNwt,
        size: item.sizeDisplay,
        material: item.material,
        typeKey: item.typeKey,
        ...next,
        flaws: item.flaws,
        noFlaws: item.noFlaws,
      });
      await tx.wnItem.update({ where: { id: itemId }, data: { ...next, title, description, ...(item.whatnotProductId ? { whatnotSyncPending: true, whatnotSyncError: null } : {}) } });
      updated++;
    }
  });
  return { updated };
}

/** A scanned barcode ID typed into the box becomes that item's number. */
export async function numberForBarcode(text: string): Promise<string | null> {
  if (parseBarcodeId(text) == null) return null;
  const item = await prisma.wnItem.findUnique({ where: { barcodeId: text.trim().toUpperCase() } });
  return item && item.displayNumber && !["SOLD", "DELETED"].includes(item.status) ? item.displayNumber : null;
}
