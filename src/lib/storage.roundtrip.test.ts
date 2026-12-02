import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ configs: [] as Record<string, unknown>[], send: vi.fn() }));
vi.mock("@aws-sdk/client-s3", async (importOriginal) => {
  const real = await importOriginal<typeof import("@aws-sdk/client-s3")>();
  class S3Client {
    constructor(config: Record<string, unknown>) {
      h.configs.push(config);
    }
    send = h.send;
  }
  return { ...real, S3Client };
});
vi.mock("@aws-sdk/s3-request-presigner", () => ({ getSignedUrl: vi.fn(async () => "https://signed.example/test.jpg") }));

import { PutObjectCommand } from "@aws-sdk/client-s3";
import { checkStorageAccess, describeS3Error, storageRoundTrip } from "./storage";

const s3Error = (name: string, status: number, message: string) => Object.assign(new Error(message), { name, $metadata: { httpStatusCode: status } });
const okBody = (n: number) => ({ Body: { transformToByteArray: async () => new Uint8Array(n) } });

beforeEach(() => {
  h.configs.length = 0;
  h.send.mockReset();
  vi.stubEnv("B2_ENDPOINT", "https://s3.us-west-004.backblazeb2.com");
  vi.stubEnv("B2_KEY_ID", "id");
  vi.stubEnv("B2_APPLICATION_KEY", "secret");
  vi.stubEnv("B2_BUCKET_NAME", "bucket");
  vi.stubEnv("B2_PUBLIC_URL", "");
});

describe("S3 client for Backblaze", () => {
  it("only sends checksums when an operation requires one", async () => {
    h.send.mockResolvedValue({});
    await checkStorageAccess();
    expect(h.configs[0]).toMatchObject({ requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED", region: "us-west-004" });
  });
});

describe("storageRoundTrip", () => {
  it("saves, reads back and returns a link the browser can show", async () => {
    h.send.mockImplementation(async (cmd: unknown) => (cmd instanceof PutObjectCommand ? {} : okBody(633)));
    expect(await storageRoundTrip()).toEqual({ ok: true, readUrl: "https://signed.example/test.jpg" });
  });

  it("says the save was refused, with Backblaze's own answer", async () => {
    h.send.mockRejectedValueOnce(s3Error("AccessDenied", 403, "Access Denied"));
    const r = await storageRoundTrip();
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.problem).toContain("Backblaze refused to save the test photo");
      expect(r.problem).toContain('"Read and Write"');
      expect(r.problem).toContain("Backblaze said: AccessDenied (403): Access Denied.");
    }
  });

  it("says when the save worked but reading back was refused", async () => {
    h.send.mockResolvedValueOnce({}).mockRejectedValueOnce(s3Error("AccessDenied", 403, "not entitled"));
    const r = await storageRoundTrip();
    expect(!r.ok && r.problem).toContain("refused to read it back");
  });

  it("reports any other refusal with the code and message", async () => {
    h.send.mockRejectedValueOnce(s3Error("InvalidArgument", 400, "Unsupported header 'x-amz-checksum-crc32' received for this API call."));
    const r = await storageRoundTrip();
    expect(!r.ok && r.problem).toBe("Saving the test photo failed. Backblaze said: InvalidArgument (400): Unsupported header 'x-amz-checksum-crc32' received for this API call.");
  });

  it("notices a photo that comes back different", async () => {
    h.send.mockResolvedValueOnce({}).mockResolvedValueOnce(okBody(10));
    expect(await storageRoundTrip()).toEqual({ ok: false, problem: "The test photo was saved but came back different." });
  });
});

describe("describeS3Error", () => {
  it("keeps it short and skips a message that only repeats the code", () => {
    expect(describeS3Error(s3Error("NoSuchBucket", 404, "NoSuchBucket"))).toBe("NoSuchBucket (404)");
    expect(describeS3Error(s3Error("X", 500, "a ".repeat(300))).length).toBeLessThan(220);
  });
});
