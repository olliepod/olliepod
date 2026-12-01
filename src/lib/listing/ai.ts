import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { prisma } from "@/lib/prisma";
import { readListingPhoto } from "@/lib/storage";
import { AI_SYSTEM_PROMPT, AiReadingSchema, planApply, type AiReading } from "./aiSchema";
import { getSettings } from "./server";

const MAX_PHOTOS_PER_ITEM = 12;

/** The one method of the SDK this module needs, so tests can pass a fake. */
export interface ParseClient {
  messages: {
    parse: (params: Anthropic.MessageCreateParamsNonStreaming & { output_config: unknown }) => Promise<{
      parsed_output: AiReading | null;
      stop_reason: string | null;
      usage: { input_tokens: number; output_tokens: number };
    }>;
  };
}

let cached: Anthropic | null = null;
function defaultClient(): ParseClient {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set. Add it in Vercel (and see docs/DECISIONS.md).");
  cached ??= new Anthropic();
  return cached as unknown as ParseClient;
}

export interface ReadInput {
  model: string;
  photos: { data: Buffer }[];
}

/** One vision call for one item. Throws a plain-language error on refusal or unparseable output. */
export async function readPhotos(input: ReadInput, client: ParseClient = defaultClient()): Promise<{ reading: AiReading; usage: { input_tokens: number; output_tokens: number } }> {
  const content: Anthropic.ContentBlockParam[] = [];
  input.photos.forEach((p, i) => {
    content.push({ type: "text", text: `Photo ${i + 1}:` });
    content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: p.data.toString("base64") } });
  });
  content.push({ type: "text", text: "Read this item. Return null for anything you cannot see clearly." });

  const res = await client.messages.parse({
    model: input.model,
    max_tokens: 2000,
    system: AI_SYSTEM_PROMPT,
    messages: [{ role: "user", content }],
    output_config: { format: zodOutputFormat(AiReadingSchema) },
  });
  if (res.stop_reason === "refusal") throw new Error("The AI declined to read these photos.");
  if (res.stop_reason === "max_tokens") throw new Error("The AI answer was cut off.");
  if (!res.parsed_output) throw new Error("The AI answer could not be understood.");
  return { reading: res.parsed_output, usage: res.usage };
}

/**
 * Reads one stored item: loads its photos from B2, calls the model, saves the raw JSON, and fills
 * fields that are still empty. Safe to call again; a re-read never overwrites what Ollie typed.
 */
export async function readItem(itemId: string, client?: ParseClient) {
  const item = await prisma.wnItem.findUniqueOrThrow({
    where: { id: itemId },
    include: { photos: { where: { deletedAt: null }, orderBy: { position: "asc" } } },
  });
  if (item.status !== "DRAFT") return { skipped: true as const };
  const photos = item.photos.filter((p) => p.kind !== "SEPARATOR").slice(0, MAX_PHOTOS_PER_ITEM);
  if (photos.length === 0) {
    await prisma.wnItem.update({ where: { id: itemId }, data: { aiStatus: "FAILED", aiError: "No photos." } });
    return { skipped: true as const };
  }

  await prisma.wnItem.update({ where: { id: itemId }, data: { aiStatus: "RUNNING", aiError: null } });
  try {
    const settings = await getSettings();
    const buffers = await Promise.all(photos.map(async (p) => ({ data: await readListingPhoto(p.b2Key) })));
    const { reading, usage } = await readPhotos({ model: settings.aiModel, photos: buffers }, client);
    const plan = planApply(item, photos, reading);

    await prisma.$transaction(async (tx) => {
      for (const [i, id] of plan.order.entries()) {
        await tx.wnPhoto.update({ where: { id }, data: { kind: plan.kinds[id], position: i } });
      }
      await tx.wnItem.update({
        where: { id: itemId },
        data: { ...plan.fields, aiStatus: "DONE", aiError: null, aiJson: { model: settings.aiModel, reading, usage } },
      });
    });
    return { skipped: false as const, reading };
  } catch (e) {
    const message = e instanceof Error ? e.message : "The AI reading failed.";
    await prisma.wnItem.update({ where: { id: itemId }, data: { aiStatus: "FAILED", aiError: message.slice(0, 500) } });
    throw e;
  }
}
