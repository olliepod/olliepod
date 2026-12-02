import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { storageProblems } from "./storage";

const VARS = ["B2_ENDPOINT", "B2_KEY_ID", "B2_APPLICATION_KEY", "B2_BUCKET_NAME"];
afterEach(() => vi.unstubAllEnvs());

function setAll(over: Record<string, string> = {}) {
  vi.stubEnv("B2_ENDPOINT", "https://s3.us-west-004.backblazeb2.com");
  vi.stubEnv("B2_KEY_ID", "id");
  vi.stubEnv("B2_APPLICATION_KEY", "secret");
  vi.stubEnv("B2_BUCKET_NAME", "bucket");
  for (const [k, v] of Object.entries(over)) vi.stubEnv(k, v);
}

describe("storageProblems", () => {
  it("is empty when all four settings are present and the endpoint looks right", () => {
    setAll();
    expect(storageProblems()).toEqual([]);
  });

  it("names every missing setting (blank counts as missing) and never includes values", () => {
    for (const v of VARS) vi.stubEnv(v, "");
    vi.stubEnv("B2_KEY_ID", "   ");
    expect(storageProblems()).toEqual(VARS.map((v) => `${v} is missing`));
  });

  it("flags an endpoint that is not a B2 S3 endpoint", () => {
    setAll({ B2_ENDPOINT: "s3.us-west-004.backblazeb2.com" });
    expect(storageProblems()).toEqual(["B2_ENDPOINT should look like https://s3.<region>.backblazeb2.com"]);
    setAll({ B2_ENDPOINT: "https://f004.backblazeb2.com" });
    expect(storageProblems()).toHaveLength(1);
  });

  it("does not leak secret values into messages", () => {
    setAll({ B2_ENDPOINT: "not-a-url-SECRETISH" });
    expect(storageProblems().join(" ")).not.toContain("SECRETISH");
  });
});
