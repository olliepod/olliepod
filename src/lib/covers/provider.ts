import "server-only";
import { createFalClient } from "@fal-ai/client";
import sharp from "sharp";
import { CREAM } from "./color";

// Image service connectors (spec Phase 6). fal.ai runs every bake-off model with one key (FAL_KEY).
// Requests go through fal's queue: submit now, check later, so no web request has to wait out a
// slow image and a closed tab loses nothing.

export type ProviderState =
  | { state: "queued" }
  | { state: "running" }
  | { state: "done"; image: { url?: string; bytes?: Buffer; contentType?: string }; inferenceMs?: number }
  | { state: "failed"; error: string };

export interface ImageProvider {
  name: string;
  submit(endpointId: string, input: Record<string, unknown>, tags: Record<string, string>): Promise<string>;
  check(endpointId: string, requestId: string): Promise<ProviderState>;
}

/** The message fal.ai gives for a failed request, without echoing secrets. */
function falError(e: unknown): string {
  const err = e as { status?: number; body?: { detail?: unknown }; message?: string };
  const detail = err.body?.detail;
  const text = typeof detail === "string" ? detail : Array.isArray(detail) ? detail.map((d: { msg?: string }) => d.msg ?? "").filter(Boolean).join("; ") : err.message;
  return `${err.status ? `fal.ai ${err.status}: ` : ""}${(text ?? "request failed").slice(0, 300)}`;
}

export function falProvider(key: string): ImageProvider {
  const fal = createFalClient({ credentials: key });
  return {
    name: "fal.ai",
    async submit(endpointId, input, tags) {
      try {
        const r = await fal.queue.submit(endpointId as never, { input: input as never, tags });
        return r.request_id;
      } catch (e) {
        throw new Error(falError(e));
      }
    },
    async check(endpointId, requestId) {
      try {
        const st = await fal.queue.status(endpointId, { requestId, logs: false });
        if (st.status === "IN_QUEUE") return { state: "queued" };
        if (st.status === "IN_PROGRESS") return { state: "running" };
        const res = await fal.queue.result(endpointId as never, { requestId });
        const img = (res.data as { images?: { url?: string; content_type?: string }[] }).images?.[0];
        if (!img?.url) return { state: "failed", error: "The model returned no image." };
        const t = st.metrics?.inference_time;
        return { state: "done", image: { url: img.url, contentType: img.content_type }, inferenceMs: t != null ? Math.round(t * 1000) : undefined };
      } catch (e) {
        return { state: "failed", error: falError(e) };
      }
    },
  };
}

/**
 * A stand-in for tests and local checks only: "generates" a cover by placing the first reference
 * photo on the cream background. Never used in production.
 */
export function fakeProvider(fetchImpl: typeof fetch = fetch): ImageProvider {
  return {
    name: "fake",
    // Stateless: the job id carries the reference photo's address, so any server process can finish it.
    async submit(_endpointId, input) {
      const urls = input.image_urls as string[];
      return `url:${urls[0]}`;
    },
    async check(_endpointId, requestId) {
      if (!requestId.startsWith("url:")) return { state: "failed", error: "Unknown fake job." };
      const res = await fetchImpl(requestId.slice(4));
      if (!res.ok) return { state: "failed", error: `Could not read the reference photo (${res.status}).` };
      const garment = await sharp(Buffer.from(await res.arrayBuffer())).resize(820, 820, { fit: "inside" }).toBuffer();
      const meta = await sharp(garment).metadata();
      const bytes = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: CREAM } })
        .composite([{ input: garment, left: Math.round((1024 - (meta.width ?? 820)) / 2), top: Math.round((1024 - (meta.height ?? 820)) / 2) }])
        .jpeg({ quality: 88 })
        .toBuffer();
      return { state: "done", image: { bytes, contentType: "image/jpeg" }, inferenceMs: 1 };
    },
  };
}

export class CoverConfigError extends Error {}

let cachedFake: ImageProvider | null = null;

/** fal.ai when FAL_KEY is set; the stand-in only when COVERS_FAKE=1 outside production. */
export function getProvider(): ImageProvider {
  const key = process.env.FAL_KEY?.trim();
  if (key) return falProvider(key);
  if (process.env.COVERS_FAKE === "1" && process.env.VERCEL_ENV !== "production") return (cachedFake ??= fakeProvider());
  throw new CoverConfigError("FAL_KEY is not set in Vercel, so covers cannot be made yet. See Whatnot Listings → Setup check.");
}
