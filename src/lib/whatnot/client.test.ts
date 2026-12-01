import { describe, expect, it } from "vitest";
import { WhatnotApiError, WhatnotClient, backoffMs, summarizeError } from "./client";

function fakeFetch(responses: Array<{ status: number; body?: unknown; headers?: Record<string, string> }>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const r = responses.shift();
    if (!r) throw new Error("no more fake responses");
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), {
      status: r.status,
      headers: r.headers,
    });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

function harness(responses: Parameters<typeof fakeFetch>[0]) {
  let clock = 0;
  const sleeps: number[] = [];
  const { impl, calls } = fakeFetch(responses);
  const client = new WhatnotClient({
    token: "wn_pat_tk_test",
    fetchImpl: impl,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    random: () => 0,
  });
  return { client, calls, sleeps };
}

describe("WhatnotClient", () => {
  it("sends bearer auth and JSON body to the v2 base URL", async () => {
    const { client, calls } = harness([{ status: 201, body: { id: "1" } }]);
    const res = await client.raw("POST", "/products", { title: "x" });
    expect(res.status).toBe(201);
    expect(calls[0].url).toBe("https://api.whatnot.com/seller-api/rest/v2/products");
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer wn_pat_tk_test");
    expect(headers["Content-Type"]).toBe("application/json");
    expect(calls[0].init.body).toBe('{"title":"x"}');
  });

  it("does not keep the auth header in returned headers", async () => {
    const { client } = harness([{ status: 200, body: {}, headers: { "RateLimit-Remaining": "7", "X-Request-ID": "abc" } }]);
    const res = await client.raw("GET", "/users/me");
    expect(res.headers).toEqual({ "ratelimit-remaining": "7", "x-request-id": "abc", "content-type": "text/plain;charset=UTF-8" });
  });

  it("retries 429 honoring Retry-After, then succeeds", async () => {
    const { client, sleeps } = harness([
      { status: 429, body: { type: "rate-limited" }, headers: { "Retry-After": "2" } },
      { status: 200, body: { ok: true } },
    ]);
    const res = await client.raw("GET", "/shows");
    expect(res.status).toBe(200);
    expect(res.attempts).toBe(2);
    expect(sleeps).toContain(2000);
  });

  it("retries 5xx and gives up after maxRetries", async () => {
    const many = Array.from({ length: 10 }, () => ({ status: 503, body: { type: "service-unavailable" } }));
    const { client, calls } = harness(many);
    const res = await client.raw("GET", "/shows");
    expect(res.status).toBe(503);
    expect(calls.length).toBe(6); // 1 + 5 retries
  });

  it("does not retry other 4xx", async () => {
    const { client, calls } = harness([{ status: 422, body: { detail: [{ loc: ["body", "title"], msg: "Field required" }] } }]);
    const res = await client.raw("POST", "/products", {});
    expect(res.status).toBe(422);
    expect(calls.length).toBe(1);
  });

  it("spaces requests at least 100 ms apart (10 per second)", async () => {
    const { client, sleeps } = harness(Array.from({ length: 3 }, () => ({ status: 200, body: {} })));
    await Promise.all([client.raw("GET", "/a"), client.raw("GET", "/b"), client.raw("GET", "/c")]);
    // First request goes immediately; each later one waits for its 100 ms slot.
    expect(sleeps.filter((s) => s > 0)).toEqual([100, 100]);
  });

  it("request() throws WhatnotApiError with the problem type", async () => {
    const { client } = harness([{ status: 404, body: { type: "product-not-found", title: "Product not found", status: 404 } }]);
    const err = (await client.request("GET", "/products/1").catch((e: unknown) => e)) as WhatnotApiError;
    expect(err).toBeInstanceOf(WhatnotApiError);
    expect(err.problemType).toBe("product-not-found");
  });

  it("refuses to build without a token", () => {
    expect(() => new WhatnotClient({ token: "" })).toThrow(/WHATNOT_API_TOKEN/);
  });
});

describe("backoffMs", () => {
  it("doubles from Retry-After and caps at 30 s", () => {
    const r = () => 0;
    expect(backoffMs(1, 1, r)).toBe(1000);
    expect(backoffMs(2, 1, r)).toBe(2000);
    expect(backoffMs(3, 2, r)).toBe(8000);
    expect(backoffMs(20, 1, r)).toBe(30000);
  });
});

describe("summarizeError", () => {
  it("formats validation and problem errors", () => {
    expect(summarizeError({ detail: [{ loc: ["body", "title"], msg: "Field required" }] })).toBe("body.title: Field required");
    expect(summarizeError({ type: "invalid-product", title: "Invalid product", detail: "Title too long" })).toBe(
      "invalid-product — Invalid product — Title too long",
    );
  });
});
