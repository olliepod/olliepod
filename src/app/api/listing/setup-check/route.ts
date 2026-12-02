import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { checkStorageAccess, createSetupCheckUrls } from "@/lib/storage";
import { getSettings } from "@/lib/listing/server";

// Setup check (behind the login like every route). Step 1 here: can the server reach the bucket
// with these keys? If so it returns a signed upload and read link so the browser can prove that
// uploads work from the phone too (that part needs the bucket's CORS rule). It also checks the
// AI key by looking up the configured model, which costs nothing. Never returns secret values.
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
  const [storage, ai] = await Promise.all([checkStorageAccess(), checkAi(settings.aiModel)]);
  const urls = storage.ok ? await createSetupCheckUrls() : null;
  return NextResponse.json({ storage, ai, aiModel: settings.aiModel, urls });
}
