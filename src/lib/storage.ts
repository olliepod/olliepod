import "server-only";
import { S3Client, PutObjectCommand, GetObjectCommand, HeadBucketCommand, HeadObjectCommand, DeleteObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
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
    // Newer AWS SDKs add CRC32 checksum headers to every upload by default. S3-compatible services
    // such as Backblaze B2 may refuse them, so only send checksums when an operation requires one
    // (the behaviour of SDKs before 3.729).
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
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

/**
 * Largest photo the app accepts. The phone shrinks photos to about 2048 px (usually well under
 * 1 MB), and Vercel refuses request bodies over 4.5 MB.
 */
export const MAX_PHOTO_BYTES = 4_000_000;

/**
 * Saves a photo the phone sent to the app. Photos go through the app rather than straight from the
 * phone to Backblaze, so the bucket needs no CORS rule. The key is derived from the batch and the
 * browser's file key, so a retry overwrites the same object.
 */
export async function putListingPhoto(batchId: string, clientKey: string, body: Uint8Array): Promise<string> {
  const bucket = requireStorage();
  const key = listingPhotoKey(batchId, clientKey);
  await getClient().send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: "image/jpeg" }));
  return key;
}

/** Saves any listing file (reference copies, generated covers) under `key`. */
export async function putListingObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
  const bucket = requireStorage();
  await getClient().send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }));
}

/** True if `key` is already stored (used to reuse resized reference photos). */
export async function listingObjectExists(key: string): Promise<boolean> {
  const bucket = requireStorage();
  try {
    await getClient().send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return true;
  } catch (e) {
    const status = (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 404) return false;
    throw e;
  }
}

/** URL the browser (or Claude) can read a stored photo from: the public URL if set, else a signed one. */
export async function listingPhotoUrl(key: string, expiresInSeconds = 3600): Promise<string> {
  const pub = receiptPublicUrl(key);
  if (pub) return pub;
  const bucket = requireStorage();
  return getSignedUrl(getClient(), new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: expiresInSeconds });
}

/** Keys of every stored file whose name starts with `prefix` (used to prune old backups). */
export async function listObjectKeys(prefix: string): Promise<string[]> {
  const bucket = requireStorage();
  const client = getClient();
  const keys: string[] = [];
  let token: string | undefined;
  do {
    const res = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
    for (const o of res.Contents ?? []) if (o.Key) keys.push(o.Key);
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

/** Deletes stored listing files. Only called after the rules in src/lib/covers/retention.ts have passed. */
export async function deleteListingObjects(keys: string[]): Promise<void> {
  const bucket = requireStorage();
  const client = getClient();
  for (const Key of keys) await client.send(new DeleteObjectCommand({ Bucket: bucket, Key }));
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
    const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
    const status = err.$metadata?.httpStatusCode;
    const said = `Backblaze said: ${describeS3Error(e)}.`;
    if (status === 403 || status === 401) return { ok: false, problem: `Backblaze refused the key. Check B2_KEY_ID and B2_APPLICATION_KEY, and that the key is allowed to use this bucket. ${said}` };
    if (status === 404 || err.name === "NotFound" || err.name === "NoSuchBucket") return { ok: false, problem: `No bucket with that B2_BUCKET_NAME at this B2_ENDPOINT. Check the spelling and that the endpoint is the one shown on the bucket's page. ${said}` };
    return { ok: false, problem: `Could not reach Backblaze. Check B2_ENDPOINT. ${said}` };
  }
}

// A 16 x 16 pink JPEG, so the browser can also show it back.
const SETUP_CHECK_IMAGE = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAQABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDnKKKK9o+2P//Z",
  "base64",
);

/**
 * Saves the test image, reads it back, and returns a link the browser can show it from. Proves the
 * key can write and read, which HeadBucket alone does not.
 */
/** "AccessDenied (403): Access Denied", from an S3 error, for the setup check. No secrets in it. */
export function describeS3Error(e: unknown): string {
  const err = e as { name?: string; Code?: string; message?: string; $metadata?: { httpStatusCode?: number } };
  const code = err.Code ?? err.name ?? "Error";
  const status = err.$metadata?.httpStatusCode;
  const message = (err.message ?? "").replace(/\s+/g, " ").trim().slice(0, 200).replace(/\.+$/, "");
  return `${code}${status ? ` (${status})` : ""}${message && message !== code ? `: ${message}` : ""}`;
}

/**
 * Saves the test image, reads it back, and returns a link the browser can show it from. Proves the
 * key can write and read, which HeadBucket alone does not. Says which step failed and what
 * Backblaze answered, so a problem can be fixed from one screenshot.
 */
export async function storageRoundTrip(): Promise<{ ok: true; readUrl: string } | { ok: false; problem: string }> {
  let step: "save" | "read" = "save";
  try {
    const bucket = requireStorage();
    const client = getClient();
    await client.send(new PutObjectCommand({ Bucket: bucket, Key: SETUP_CHECK_KEY, Body: SETUP_CHECK_IMAGE, ContentType: "image/jpeg" }));
    step = "read";
    const got = await client.send(new GetObjectCommand({ Bucket: bucket, Key: SETUP_CHECK_KEY }));
    const bytes = got.Body ? await got.Body.transformToByteArray() : new Uint8Array();
    if (bytes.length !== SETUP_CHECK_IMAGE.length) return { ok: false, problem: "The test photo was saved but came back different." };
    const readUrl = await listingPhotoUrl(SETUP_CHECK_KEY);
    return { ok: true, readUrl };
  } catch (e) {
    const status = (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    const said = `Backblaze said: ${describeS3Error(e)}.`;
    if (step === "save" && (status === 401 || status === 403)) {
      return { ok: false, problem: `Backblaze refused to save the test photo. The key needs Type of access "Read and Write", access to this bucket, and no file name prefix. ${said}` };
    }
    if (step === "read" && (status === 401 || status === 403)) {
      return { ok: false, problem: `The test photo was saved, but Backblaze refused to read it back. The key needs "Read and Write" (not "Write Only"). ${said}` };
    }
    return { ok: false, problem: `${step === "save" ? "Saving" : "Reading back"} the test photo failed. ${said}` };
  }
}
