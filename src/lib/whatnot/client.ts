// Minimal Whatnot Seller API client (REST v2).
//
// Facts it relies on are recorded in docs/WHATNOT_API_NOTES.md:
// - Base URL https://api.whatnot.com/seller-api/rest/v2, `Authorization: Bearer <token>`.
// - 10 requests per second per seller per app. 429 carries `Retry-After` (seconds).
// - Errors are RFC 9457 problem+json, except 422 validation errors ({ detail: [...] }).
//
// No `server-only` import here on purpose: the Phase 0 probe script runs this
// under plain Node (tsx). Never import it from a client component — it reads the
// token from the environment.

export const WHATNOT_BASE_URL = "https://api.whatnot.com/seller-api/rest/v2";

export type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";

export interface WhatnotResponse<T = unknown> {
  status: number;
  ok: boolean;
  body: T;
  /** Rate-limit and request-id headers only; never the auth header. */
  headers: Record<string, string>;
  attempts: number;
}

export class WhatnotApiError extends Error {
  constructor(
    public readonly method: HttpMethod,
    public readonly path: string,
    public readonly response: WhatnotResponse,
  ) {
    super(`Whatnot ${method} ${path} failed with ${response.status}: ${summarizeError(response.body)}`);
    this.name = "WhatnotApiError";
  }

  /** RFC 9457 problem `type`, e.g. "product-not-found", when present. */
  get problemType(): string | undefined {
    const b = this.response.body as { type?: unknown } | null;
    return b && typeof b.type === "string" ? b.type : undefined;
  }
}

export function summarizeError(body: unknown): string {
  if (body == null) return "(empty body)";
  if (typeof body === "string") return body.slice(0, 500);
  const b = body as { title?: string; detail?: unknown; type?: string };
  if (Array.isArray(b.detail)) {
    return b.detail
      .map((d: { loc?: unknown[]; msg?: string }) => `${(d.loc ?? []).join(".")}: ${d.msg ?? "?"}`)
      .join("; ");
  }
  const errors = (body as { errors?: unknown }).errors;
  const extra = Array.isArray(errors) && errors.length ? ` [${errors.map((e) => (typeof e === "string" ? e : JSON.stringify(e))).join("; ").slice(0, 400)}]` : "";
  return [b.type, b.title, typeof b.detail === "string" ? b.detail : undefined].filter(Boolean).join(" — ") + extra;
}

const KEPT_HEADERS = ["ratelimit-limit", "ratelimit-remaining", "ratelimit-reset", "retry-after", "x-request-id", "content-type", "location"];

export interface ClientOptions {
  token: string;
  baseUrl?: string;
  /** Minimum gap between request starts. 100 ms = 10 req/s. */
  minIntervalMs?: number;
  maxRetries?: number;
  /** Injected for tests. */
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  random?: () => number;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Exponential backoff with jitter: base * 2^(attempt-1), capped, plus up to 250 ms jitter. */
export function backoffMs(attempt: number, retryAfterSeconds: number | null, random: () => number): number {
  const baseMs = Math.max(1000, (retryAfterSeconds ?? 1) * 1000);
  const exp = Math.min(baseMs * 2 ** (attempt - 1), 30_000);
  return exp + Math.floor(random() * 250);
}

export function isRetryable(status: number): boolean {
  return status === 429 || status >= 500;
}

export class WhatnotClient {
  private readonly token: string;
  private readonly baseUrl: string;
  private readonly minIntervalMs: number;
  private readonly maxRetries: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly random: () => number;
  private nextSlot = 0;

  constructor(opts: ClientOptions) {
    if (!opts.token) throw new Error("WHATNOT_API_TOKEN is not set.");
    this.token = opts.token;
    this.baseUrl = (opts.baseUrl ?? WHATNOT_BASE_URL).replace(/\/$/, "");
    this.minIntervalMs = opts.minIntervalMs ?? 100;
    this.maxRetries = opts.maxRetries ?? 5;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.sleep = opts.sleep ?? defaultSleep;
    this.now = opts.now ?? Date.now;
    this.random = opts.random ?? Math.random;
  }

  /** Reserve the next send slot so concurrent callers stay under the rate limit. */
  private async throttle(): Promise<void> {
    const now = this.now();
    const slot = Math.max(now, this.nextSlot);
    this.nextSlot = slot + this.minIntervalMs;
    if (slot > now) await this.sleep(slot - now);
  }

  /** Sends a request and returns the response, retrying 429 and 5xx. Never throws on HTTP status. */
  async raw<T = unknown>(method: HttpMethod, path: string, body?: unknown): Promise<WhatnotResponse<T>> {
    const url = `${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    for (let attempt = 1; ; attempt++) {
      await this.throttle();
      const res = await this.fetchImpl(url, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: "application/json",
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const headers: Record<string, string> = {};
      for (const h of KEPT_HEADERS) {
        const v = res.headers.get(h);
        if (v != null) headers[h] = v;
      }
      const text = await res.text();
      let parsed: unknown = text;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          // keep raw text
        }
      } else {
        parsed = null;
      }
      const out: WhatnotResponse<T> = { status: res.status, ok: res.ok, body: parsed as T, headers, attempts: attempt };
      if (!isRetryable(res.status) || attempt > this.maxRetries) return out;
      const ra = res.headers.get("retry-after");
      const raSeconds = ra != null && /^\d+(\.\d+)?$/.test(ra) ? Number(ra) : null;
      await this.sleep(backoffMs(attempt, raSeconds, this.random));
    }
  }

  /** Like raw(), but throws WhatnotApiError on any non-2xx status. */
  async request<T = unknown>(method: HttpMethod, path: string, body?: unknown): Promise<T> {
    const res = await this.raw<T>(method, path, body);
    if (!res.ok) throw new WhatnotApiError(method, path, res as WhatnotResponse);
    return res.body;
  }
}

/** Client built from WHATNOT_API_TOKEN. */
export function whatnotFromEnv(env: NodeJS.ProcessEnv = process.env): WhatnotClient {
  return new WhatnotClient({ token: env.WHATNOT_API_TOKEN ?? "" });
}
