import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/listing/server", () => ({ getBatch: vi.fn() }));
vi.mock("@/lib/storage", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/storage")>()), putListingPhoto: vi.fn() }));

import { getBatch } from "@/lib/listing/server";
import { StorageNotConfiguredError, putListingPhoto } from "@/lib/storage";
import { POST } from "./route";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const req = (query: string, body: Uint8Array, headers: Record<string, string> = {}) =>
  new NextRequest(`http://localhost/api/listing/photos/upload?${query}`, { method: "POST", body: Buffer.from(body), headers: { "content-type": "image/jpeg", ...headers } });

beforeEach(() => {
  vi.mocked(getBatch).mockResolvedValue({ id: "b1", status: "OPEN" } as never);
  vi.mocked(putListingPhoto).mockReset().mockResolvedValue("listing/b1/abc.jpg");
});

describe("POST /api/listing/photos/upload", () => {
  it("saves a JPEG and returns its key", async () => {
    const res = await POST(req("batchId=b1&clientKey=IMG_1.jpeg|4|1", JPEG));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ key: "listing/b1/abc.jpg" });
    expect(putListingPhoto).toHaveBeenCalledWith("b1", "IMG_1.jpeg|4|1", JPEG);
  });

  it("rejects a request without a batch or file key", async () => {
    expect((await POST(req("batchId=b1", JPEG))).status).toBe(400);
  });

  it("rejects something that is not a JPEG, and an empty body", async () => {
    expect((await POST(req("batchId=b1&clientKey=k", new Uint8Array([0x89, 0x50, 0x4e, 0x47])))).status).toBe(400);
    expect((await POST(req("batchId=b1&clientKey=k", new Uint8Array([])))).status).toBe(400);
    expect(putListingPhoto).not.toHaveBeenCalled();
  });

  it("rejects a photo over the size limit before reading it", async () => {
    expect((await POST(req("batchId=b1&clientKey=k", JPEG, { "content-length": "5000000" }))).status).toBe(413);
    expect(putListingPhoto).not.toHaveBeenCalled();
  });

  it("refuses a missing or finalized batch", async () => {
    vi.mocked(getBatch).mockResolvedValueOnce(null);
    expect((await POST(req("batchId=nope&clientKey=k", JPEG))).status).toBe(404);
    vi.mocked(getBatch).mockResolvedValueOnce({ id: "b1", status: "FINALIZED" } as never);
    expect((await POST(req("batchId=b1&clientKey=k", JPEG))).status).toBe(409);
  });

  it("answers 503 storage_not_configured when photo storage is not set up", async () => {
    vi.mocked(putListingPhoto).mockRejectedValueOnce(new StorageNotConfiguredError(["B2_BUCKET_NAME is missing"]));
    const res = await POST(req("batchId=b1&clientKey=k", JPEG));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "storage_not_configured" });
  });

  it("answers 502 (worth retrying) when Backblaze has a hiccup", async () => {
    vi.mocked(putListingPhoto).mockRejectedValueOnce(new Error("socket hang up"));
    expect((await POST(req("batchId=b1&clientKey=k", JPEG))).status).toBe(502);
  });
});
