import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { checkStorageAccess, storageRoundTrip } from "@/lib/storage";
import { getSettings } from "@/lib/listing/server";

// Setup check (behind the login like every route). Storage: can the app reach the bucket with these
// keys, and can it save and read a file? If so it returns a link to the test image so the browser
// can show it, the same way the app shows photos. AI: looks up the configured model, which costs
// nothing. Never returns secret values.
export const maxDuration = 30;

async function checkAi(model: string): Promise<{ ok: true } | { ok: false; problem: string }> {
  if (!process.env.ANTHROPIC_API_KEY?.trim()) return { ok: false, problem: "ANTHROPIC_API_KEY is missing." };
  try {
    await new Anthropic({ maxRetries: 1, timeout: 15_000 }).models.retrieve(model);
    return { ok: true };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { ok: false, problem: "Anthropic refused the key. Check ANTHROPIC_API_KEY." };
    if (e instanceof Anthropic.PermissionDeniedError) return { ok: false, problem: "The key is not allowed to use the API. Check the key's workspace in the Anthropic Console." };
    if (e instanceof Anthropic.NotFoundError) return { ok: false, problem: `The model ${model} is not available to this key.` };
    if (e instanceof Anthropic.APIError) return { ok: false, problem: `Anthropic answered with an error (${e.status ?? "no status"}).` };
    return { ok: false, problem: "Could not reach Anthropic." };
  }
}

export async function POST() {
  const settings = await getSettings();
  const [access, ai] = await Promise.all([checkStorageAccess(), checkAi(settings.aiModel)]);
  const roundTrip = access.ok ? await storageRoundTrip() : null;
  return NextResponse.json({ access, roundTrip, ai, aiModel: settings.aiModel });
}
