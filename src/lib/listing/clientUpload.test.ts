import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./clientImage", () => ({
  clientKeyFor: (f: File) => `${f.name}|${f.size}|${f.lastModified}`,
  processPhoto: vi.fn(async () => ({ blob: new Blob(["x"]), width: 10, height: 10, capturedAt: null, isSeparator: false })),
}));

import { processPhoto } from "./clientImage";
import { STORAGE_NOT_SET_UP, uploadFiles } from "./clientUpload";

type Reply = { status: number; body: unknown };
let routes: Record<string, (body: unknown) => Reply>;
let calls: string[];
let putBehaviour: "ok" | "network-error";
let puts: number;

class FakeXhr {
  status = 0;
  timeout = 0;
  upload = { onprogress: null as unknown };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  open() {}
  setRequestHeader() {}
  send() {
    puts++;
    queueMicrotask(() => {
      if (putBehaviour === "ok") {
        this.status = 200;
        this.onload?.();
      } else this.onerror?.();
    });
  }
}

const files = (n: number) => Array.from({ length: n }, (_, i) => new File(["data"], `IMG_${i}.jpeg`, { lastModified: 1000 + i }));

beforeEach(() => {
  calls = [];
  puts = 0;
  putBehaviour = "ok";
  vi.mocked(processPhoto).mockClear();
  routes = {
    "/api/listing/photos/check": () => ({ status: 200, body: { done: [], storage: { ready: true, problems: [] } } }),
    "/api/listing/photos/presign": () => ({ status: 200, body: { uploadUrl: "https://b2.example/put", key: "k" } }),
    "/api/listing/photos": () => ({ status: 200, body: { id: "p" } }),
  };
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { body?: string }) => {
      calls.push(url);
      const r = routes[url]?.(init?.body ? JSON.parse(init.body) : null) ?? { status: 404, body: {} };
      return new Response(JSON.stringify(r.body), { status: r.status });
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

describe("uploadFiles", () => {
  it("uploads every photo when storage is set up", async () => {
    const r = await uploadFiles("b1", files(4), () => {}, { retryBaseMs: 1 });
    expect(r.fatal).toBeNull();
    expect(r.states.map((s) => s.status)).toEqual(["done", "done", "done", "done"]);
    expect(puts).toBe(4);
  });

  it("stops before processing anything when the server says storage is not set up", async () => {
    routes["/api/listing/photos/check"] = () => ({ status: 200, body: { done: [], storage: { ready: false, problems: ["B2_BUCKET_NAME is missing"] } } });
    const r = await uploadFiles("b1", files(39), () => {}, { retryBaseMs: 1 });
    expect(r.fatal).toBe(STORAGE_NOT_SET_UP);
    expect(processPhoto).not.toHaveBeenCalled();
    expect(calls.filter((c) => c.endsWith("/presign"))).toHaveLength(0);
    expect(r.states.every((s) => s.status === "failed" && s.error === "Not started.")).toBe(true);
  });

  it("stops the whole upload on the first 'storage not configured' answer, without retrying it", async () => {
    routes["/api/listing/photos/check"] = () => ({ status: 200, body: { done: [] } }); // an older server without the flag
    routes["/api/listing/photos/presign"] = () => ({ status: 503, body: { error: "Photo storage is not set up: B2_BUCKET_NAME is missing.", code: "storage_not_configured" } });
    const r = await uploadFiles("b1", files(39), () => {}, { retryBaseMs: 1 });
    expect(r.fatal).toBe(STORAGE_NOT_SET_UP);
    // At most one presign per worker that had already started (3), never 39 x 4 retries.
    expect(calls.filter((c) => c.endsWith("/presign")).length).toBeLessThanOrEqual(3);
    expect(r.states.filter((s) => s.error === "Not started.").length).toBeGreaterThanOrEqual(36);
  });

  it("does not retry a request the server rejects as invalid", async () => {
    routes["/api/listing/photos"] = () => ({ status: 400, body: { error: "Invalid request." } });
    const r = await uploadFiles("b1", files(1), () => {}, { retryBaseMs: 1 });
    expect(r.states[0]).toMatchObject({ status: "failed", error: "Invalid request." });
    expect(calls.filter((c) => c === "/api/listing/photos")).toHaveLength(1);
  });

  it("retries server errors and succeeds when the server recovers", async () => {
    let n = 0;
    routes["/api/listing/photos"] = () => (++n < 3 ? { status: 500, body: { error: "boom" } } : { status: 200, body: { id: "p" } });
    const r = await uploadFiles("b1", files(1), () => {}, { retryBaseMs: 1 });
    expect(r.states[0].status).toBe("done");
    expect(n).toBe(3);
  });

  it("explains a likely CORS problem when every upload to storage is blocked", async () => {
    putBehaviour = "network-error";
    const r = await uploadFiles("b1", files(3), () => {}, { retryBaseMs: 1 });
    expect(r.states.every((s) => s.status === "failed" && s.error === "Could not reach photo storage.")).toBe(true);
    expect(r.fatal).toContain("CORS");
  });

  it("skips photos the server already has (resume)", async () => {
    routes["/api/listing/photos/check"] = () => ({ status: 200, body: { done: ["IMG_0.jpeg|4|1000"], storage: { ready: true, problems: [] } } });
    const r = await uploadFiles("b1", files(2), () => {}, { retryBaseMs: 1 });
    expect(r.states.map((s) => s.status)).toEqual(["skipped", "done"]);
    expect(puts).toBe(1);
  });
});
