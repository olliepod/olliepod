import "server-only";
import { S3Client, PutObjectCommand, GetObjectCommand, HeadBucketCommand } from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

// Backblaze B2's S3-compatible endpoint is bucket-specific and copy-pasteable
// straight from the bucket's details page in the B2 console (looks like
// https://s3.us-west-004.backblazeb2.com) -- the region is embedded in it,
// so there's no separate B2_REGION to configure.
function regionFromEndpoint(endpoint: string): string {
  const match = endpoint.match(/^https?:\/\/s3\.([^.]+)\.backblazeb2\.com\/?$/);
  if (!match) {
    throw new Error("B2_ENDPOINT must look like https://s3.<region>.backblazeb2.com");
  }
  return match[1];
}

function getClient() {
  const endpoint = process.env.B2_ENDPOINT;
  const accessKeyId = process.env.B2_KEY_ID;
  const secretAccessKey = process.env.B2_APPLICATION_KEY;

  if (!endpoint || !accessKeyId || !secretAccessKey) {
    throw new Error("B2 is not configured — set B2_ENDPOINT, B2_KEY_ID, and B2_APPLICATION_KEY.");
  }

  return new S3Client({
    region: regionFromEndpoint(endpoint),
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
  });
}

const ALLOWED_CONTENT_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "application/pdf"]);

// Receipts/screenshots — haul receipt photos and Vinted itemized-order
// screenshots (Section 2 "Receipt tracking").
export async function createReceiptUploadUrl(fileName: string, contentType: string) {
  if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
    throw new Error(`Unsupported file type: ${contentType}`);
  }

  const bucket = process.env.B2_BUCKET_NAME;
  if (!bucket) throw new Error("B2_BUCKET_NAME is not configured.");

  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const key = `receipts/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}-${safeName}`;

  const client = getClient();
  const uploadUrl = await getSignedUrl(
    client,
    new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType }),
    { expiresIn: 300 }
  );

  return { uploadUrl, key };
}

export function receiptPublicUrl(key: string): string | null {
  const base = process.env.B2_PUBLIC_URL;
  if (!base) return null;
  return `${base.replace(/\/$/, "")}/${key}`;
}

// ---------------------------------------------------------------------------
// Whatnot listing photos (docs/SPEC.md Phase 1). The key is derived from the
// batch and the browser's file key, so a retried upload overwrites the same
// object instead of leaving a duplicate.
// ---------------------------------------------------------------------------

export function listingPhotoKey(batchId: string, clientKey: string): string {
  const hash = createHash("sha256").update(clientKey).digest("hex").slice(0, 32);
  return `listing/${batchId}/${hash}.jpg`;
}

/** The four settings photo storage cannot work without. B2_PUBLIC_URL is optional. */
export const STORAGE_SETTINGS = ["B2_ENDPOINT", "B2_KEY_ID", "B2_APPLICATION_KEY", "B2_BUCKET_NAME"] as const;

/** Thrown before any photo work starts when storage settings are missing, so uploads stop at once. */
export class StorageNotConfiguredError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Photo storage is not set up: ${problems.join(", ")}.`);
    this.name = "StorageNotConfiguredError";
  }
}

/** Plain-language problems with the storage settings; empty when all four are present and valid. Never includes values. */
export function storageProblems(): string[] {
  const problems: string[] = STORAGE_SETTINGS.filter((name) => !process.env[name]?.trim()).map((name) => `${name} is missing`);
  const endpoint = process.env.B2_ENDPOINT?.trim();
  if (endpoint && !/^https?:\/\/s3\.[^.]+\.backblazeb2\.com\/?$/.test(endpoint)) {
    problems.push("B2_ENDPOINT should look like https://s3.<region>.backblazeb2.com");
  }
  return problems;
}

function requireStorage(): string {
  const problems = storageProblems();
  if (problems.length) throw new StorageNotConfiguredError(problems);
  return process.env.B2_BUCKET_NAME!.trim();
}

export async function createListingUploadUrl(batchId: string, clientKey: string) {
  const bucket = requireStorage();
  const key = listingPhotoKey(batchId, clientKey);
  // The browser always sends a JPEG (it converts HEIC and resizes first).
  const uploadUrl = await getSignedUrl(
    getClient(),
    new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: "image/jpeg" }),
    { expiresIn: 900 }
  );
  return { uploadUrl, key };
}

/** URL the browser (or Claude) can read a stored photo from: the public URL if set, else a signed one. */
export async function listingPhotoUrl(key: string): Promise<string> {
  const pub = receiptPublicUrl(key);
  if (pub) return pub;
  const bucket = requireStorage();
  return getSignedUrl(getClient(), new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: 3600 });
}

/** Download a stored photo (used to send it to Claude as base64). */
export async function readListingPhoto(key: string): Promise<Buffer> {
  const bucket = requireStorage();
  const res = await getClient().send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!res.Body) throw new Error(`Photo ${key} is empty.`);
  return Buffer.from(await res.Body.transformToByteArray());
}

// ---------------------------------------------------------------------------
// Setup check (/listing/setup): proves the keys work from the server, then hands
// the browser a signed upload and read link so it can prove CORS works too.
// ---------------------------------------------------------------------------

const SETUP_CHECK_KEY = "listing/_setup-check/test.jpg";

export type StorageCheck = { ok: true } | { ok: false; problem: string };

/** Asks B2 whether these keys can reach this bucket. Never returns secret values. */
export async function checkStorageAccess(): Promise<StorageCheck> {
  const problems = storageProblems();
  if (problems.length) return { ok: false, problem: `Settings missing or wrong: ${problems.join("; ")}.` };
  try {
    await getClient().send(new HeadBucketCommand({ Bucket: process.env.B2_BUCKET_NAME!.trim() }));
    return { ok: true };
  } catch (e) {
    const err = e as { name?: string; $metadata?: { httpStatusCode?: number }; message?: string };
    const status = err.$metadata?.httpStatusCode;
    if (status === 403 || status === 401) return { ok: false, problem: "Backblaze refused the key. Check B2_KEY_ID and B2_APPLICATION_KEY, and that the key is allowed to use this bucket." };
    if (status === 404 || err.name === "NotFound" || err.name === "NoSuchBucket") return { ok: false, problem: "No bucket with that B2_BUCKET_NAME at this B2_ENDPOINT. Check the spelling and that the endpoint is the one shown on the bucket's page." };
    return { ok: false, problem: `Could not reach Backblaze (${err.name ?? "error"}${status ? ` ${status}` : ""}). Check B2_ENDPOINT.` };
  }
}

/** A signed upload link and read link for one small, fixed test object (overwritten each time). */
export async function createSetupCheckUrls() {
  const bucket = requireStorage();
  const client = getClient();
  const [uploadUrl, readUrl] = await Promise.all([
    getSignedUrl(client, new PutObjectCommand({ Bucket: bucket, Key: SETUP_CHECK_KEY, ContentType: "image/jpeg" }), { expiresIn: 300 }),
    getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: SETUP_CHECK_KEY }), { expiresIn: 300 }),
  ]);
  return { uploadUrl, readUrl };
}
