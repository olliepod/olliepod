// Image models in the bake-off (spec Phase 6 section 1). All run through one fal.ai account
// (FAL_KEY). Endpoint ids, inputs and prices were read from fal.ai's model pages on 2026-12-03;
// estimates were corrected on 2026-12-04 from what Ollie's bake-off actually cost (fal.ai Usage).
// Pure: the inputs are built here, the calls are made in server.ts.

export interface Candidate {
  key: string;
  label: string;
  maker: string;
  endpointId: string;
  /** Extra input fields for this model; prompt and image_urls are added for every model. */
  params: Record<string, unknown>;
  /**
   * Estimated US dollars per cover with 3 reference photos of about 1 megapixel. Flat-priced
   * models are exact; token-priced OpenAI models are estimates. fal.ai's Usage page shows the real
   * charge per endpoint, so GPT Image 2 medium and low (one endpoint) show as one line there.
   */
  estCostUsd: number;
  priceNote: string;
}

export const CANDIDATES: readonly Candidate[] = [
  {
    key: "gpt-image-2-medium",
    label: "GPT Image 2 (medium)",
    maker: "OpenAI",
    endpointId: "openai/gpt-image-2/edit",
    params: { quality: "medium", image_size: "square_hd", output_format: "jpeg" },
    estCostUsd: 0.064,
    priceNote:
      "Token-priced. Ollie's bake-off (5 medium + 5 low) cost $0.52 in all; split by render tokens (about $0.032 at medium, $0.008 at low), each also pays about $0.032 to read the photos and prompt (estimate).",
  },
  {
    key: "gpt-image-2-low",
    label: "GPT Image 2 (low)",
    maker: "OpenAI",
    endpointId: "openai/gpt-image-2/edit",
    params: { quality: "low", image_size: "square_hd", output_format: "jpeg" },
    estCostUsd: 0.04,
    priceNote: "Token-priced: about $0.008 to render plus about $0.032 to read the photos and prompt, the same reading cost as medium (estimate from the bake-off's $0.52).",
  },
  {
    key: "gpt-image-2.5-flare-medium",
    label: "GPT Image 2.5 Flare (medium)",
    maker: "OpenAI",
    endpointId: "openai/gpt-image-2.5/flare/edit",
    params: { quality: "medium", image_size: "square_hd", output_format: "jpeg" },
    estCostUsd: 0.036,
    priceNote: "Token-priced. Measured: 5 bake-off covers cost $0.18 on fal.ai.",
  },
  {
    key: "nano-banana",
    label: "Nano Banana",
    maker: "Google",
    endpointId: "fal-ai/nano-banana/edit",
    params: { aspect_ratio: "1:1", output_format: "jpeg" },
    estCostUsd: 0.0398,
    priceNote: "$0.0398 per image.",
  },
  {
    key: "nano-banana-2",
    label: "Nano Banana 2",
    maker: "Google",
    endpointId: "fal-ai/nano-banana-2/edit",
    params: { aspect_ratio: "1:1", resolution: "1K", output_format: "jpeg" },
    estCostUsd: 0.08,
    priceNote: "$0.08 per image at 1K.",
  },
  {
    key: "seedream-4.5",
    label: "Seedream 4.5",
    maker: "ByteDance",
    endpointId: "fal-ai/bytedance/seedream/v4.5/edit",
    params: { image_size: { width: 2048, height: 2048 }, max_images: 1 },
    estCostUsd: 0.04,
    priceNote: "$0.04 per image, 2048 px at no extra cost.",
  },
  {
    key: "flux-2-pro",
    label: "FLUX.2 Pro",
    maker: "Black Forest Labs",
    endpointId: "fal-ai/flux-2-pro/edit",
    params: { image_size: "square_hd", output_format: "jpeg" },
    estCostUsd: 0.06,
    priceNote: "$0.03 for the output megapixel plus $0.015 per megapixel of reference photos. Measured: 5 bake-off covers cost $0.30.",
  },
  {
    key: "flux-2",
    label: "FLUX.2",
    maker: "Black Forest Labs",
    endpointId: "fal-ai/flux-2/edit",
    params: { image_size: "square_hd", output_format: "jpeg" },
    estCostUsd: 0.048,
    priceNote: "$0.012 per megapixel of input and output (3 refs + 1 output).",
  },
  {
    key: "qwen-image-edit-2511",
    label: "Qwen Image Edit",
    maker: "Alibaba",
    endpointId: "fal-ai/qwen-image-edit-2511",
    params: { image_size: "square_hd", output_format: "jpeg" },
    estCostUsd: 0.03,
    priceNote: "$0.03 per megapixel.",
  },
];

export function candidateByKey(key: string | null | undefined): Candidate | undefined {
  return CANDIDATES.find((c) => c.key === key);
}

/** The full request input for one cover: model settings plus the prompt and the reference photo URLs. */
export function buildInput(candidate: Candidate, prompt: string, imageUrls: string[]): Record<string, unknown> {
  if (imageUrls.length === 0) throw new Error("A cover needs at least one reference photo.");
  return { ...candidate.params, prompt, image_urls: imageUrls, num_images: 1 };
}

/**
 * "Regenerate at medium" (decision 2026-12-04): when the chosen model has a better setting of the same
 * model, the review screen offers it for single covers that came out sloppy.
 */
const UPGRADES: Readonly<Record<string, { key: string; button: string }>> = {
  "gpt-image-2-low": { key: "gpt-image-2-medium", button: "Regenerate at medium" },
};

export function upgradeFor(chosenKey: string | null | undefined): { candidate: Candidate; button: string } | null {
  const up = chosenKey ? UPGRADES[chosenKey] : undefined;
  const candidate = up && candidateByKey(up.key);
  return up && candidate ? { candidate, button: up.button } : null;
}

/** Most reference photos sent per item: the cover photo first, then details (tags included). */
export const MAX_REFERENCE_PHOTOS = 3;
/** Reference photos are sent at this longest side: enough detail, and models that charge for input megapixels stay cheap. */
export const REFERENCE_MAX_SIDE = 1024;
