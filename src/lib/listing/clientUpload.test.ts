import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./clientImage", () => ({
  clientKeyFor: (f: File) => `${f.name}|${f.size}|${f.lastModified}`,
  processPhoto: vi.fn(async () => ({ blob: new Blob(["x"]), width: 10, height: 10, capturedAt: null, isSeparator: false })),
}));

import { processPhoto } from "./clientImage";
import { STORAGE_NOT_SET_UP, uploadFiles } from "./clientUpload";

type Reply = { status: number; body: unknown };
let routes: Record<string, (body: unknown) => Reply>;
let upload: () => Reply | "network-error";
let calls: string[];
let uploads: string[];

/** Stands in for the browser's XMLHttpRequest, which sends the photo to /api/listing/photos/upload. */
class FakeXhr {
  status = 0;
  timeout = 0;
  responseText = "";
  url = "";
  upload = { onprogress: null as unknown };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  open(_method: string, url: string) {
    this.url = url;
  }
  setRequestHeader() {}
  send() {
    uploads.push(this.url);
    queueMicrotask(() => {
      const r = upload();
      if (r === "network-error") return this.onerror?.();
      this.status = r.status;
      this.responseText = JSON.stringify(r.body);
      this.onload?.();
    });
  }
}

const files = (n: number) => Array.from({ length: n }, (_, i) => new File(["data"], `IMG_${i}.jpeg`, { lastModified: 1000 + i }));

beforeEach(() => {
  calls = [];
  uploads = [];
  vi.mocked(processPhoto).mockClear();
  upload = () => ({ status: 200, body: { key: "k" } });
  routes = {
    "/api/listing/photos/check": () => ({ status: 200, body: { done: [], storage: { ready: true, problems: [] } } }),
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
  it("sends every photo to the app, then registers it", async () => {
    const r = await uploadFiles("b1", files(4), () => {}, { retryBaseMs: 1 });
    expect(r.fatal).toBeNull();
    expect(r.states.map((s) => s.status)).toEqual(["done", "done", "done", "done"]);
    expect(uploads).toHaveLength(4);
    expect(uploads[0]).toBe("/api/listing/photos/upload?batchId=b1&clientKey=IMG_0.jpeg%7C4%7C1000");
    expect(calls.filter((c) => c === "/api/listing/photos")).toHaveLength(4);
  });

  it("stops before processing anything when the server says storage is not set up", async () => {
    routes["/api/listing/photos/check"] = () => ({ status: 200, body: { done: [], storage: { ready: false, problems: ["B2_BUCKET_NAME is missing"] } } });
    const r = await uploadFiles("b1", files(39), () => {}, { retryBaseMs: 1 });
    expect(r.fatal).toBe(STORAGE_NOT_SET_UP);
    expect(processPhoto).not.toHaveBeenCalled();
    expect(uploads).toHaveLength(0);
    expect(r.states.every((s) => s.status === "failed" && s.error === "Not started.")).toBe(true);
  });

  it("stops the whole upload on the first 'storage not configured' answer, without retrying it", async () => {
    routes["/api/listing/photos/check"] = () => ({ status: 200, body: { done: [] } }); // an older server without the flag
    upload = () => ({ status: 503, body: { error: "Photo storage is not set up.", code: "storage_not_configured" } });
    const r = await uploadFiles("b1", files(39), () => {}, { retryBaseMs: 1 });
    expect(r.fatal).toBe(STORAGE_NOT_SET_UP);
    expect(uploads.length).toBeLessThanOrEqual(3); // at most one per worker already started, never 39 x 4
    expect(r.states.filter((s) => s.error === "Not started.").length).toBeGreaterThanOrEqual(36);
  });

  it("does not retry a photo the app rejects as invalid or too large", async () => {
    upload = () => ({ status: 413, body: { error: "This photo is too large." } });
    const r = await uploadFiles("b1", files(1), () => {}, { retryBaseMs: 1 });
    expect(r.states[0]).toMatchObject({ status: "failed", error: "This photo is too large." });
    expect(uploads).toHaveLength(1);
  });

  it("retries storage hiccups and dropped connections, then succeeds", async () => {
    const seq: (Reply | "network-error")[] = ["network-error", { status: 502, body: { error: "try again" } }, { status: 200, body: { key: "k" } }];
    upload = () => seq.shift()!;
    const r = await uploadFiles("b1", files(1), () => {}, { retryBaseMs: 1 });
    expect(r.states[0].status).toBe("done");
    expect(uploads).toHaveLength(3);
  });

  it("gives up after four attempts and says why", async () => {
    upload = () => "network-error";
    const r = await uploadFiles("b1", files(1), () => {}, { retryBaseMs: 1 });
    expect(r.states[0]).toMatchObject({ status: "failed", error: "No connection to OlliePod." });
    expect(uploads).toHaveLength(4);
  });

  it("skips photos the server already has (resume)", async () => {
    routes["/api/listing/photos/check"] = () => ({ status: 200, body: { done: ["IMG_0.jpeg|4|1000"], storage: { ready: true, problems: [] } } });
    const r = await uploadFiles("b1", files(2), () => {}, { retryBaseMs: 1 });
    expect(r.states.map((s) => s.status)).toEqual(["skipped", "done"]);
    expect(uploads).toHaveLength(1);
  });
});
