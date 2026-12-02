// Browser-only upload manager: processes each photo, uploads it straight to B2 with a progress
// bar, retries on failure, and skips anything the server already has (resume). Every chunk the
// user selects joins the same batch. Never import this from server code.
//
// Errors that retrying cannot fix (photo storage not set up, a bad request) are not retried, and
// "storage not set up" stops the whole upload at once with one message.
import { clientKeyFor, processPhoto } from "./clientImage";

export type UploadStatus = "queued" | "checking" | "processing" | "uploading" | "saving" | "done" | "skipped" | "failed";

export interface UploadState {
  key: string;
  name: string;
  status: UploadStatus;
  /** 0-100 while uploading. */
  progress: number;
  isSeparator?: boolean;
  error?: string;
}

export interface UploadResult {
  states: UploadState[];
  /** Set when the whole upload stopped for one reason that applies to every photo. */
  fatal: string | null;
}

export const STORAGE_NOT_SET_UP =
  "Photo storage isn't set up yet, so nothing was uploaded. Open Whatnot Listings → Setup check to see what is missing.";

const CONCURRENCY = 3;
const MAX_ATTEMPTS = 4;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class RequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string | null,
  ) {
    super(message);
    this.name = "RequestError";
  }

  /** Network blips, timeouts, rate limits and server errors are worth retrying; the rest are not. */
  get retryable(): boolean {
    if (this.code === "storage_not_configured") return false;
    return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new RequestError("No connection to OlliePod.", 0, null);
  }
  const json = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!res.ok) throw new RequestError(json.error ?? `Request failed (${res.status}).`, res.status, json.code ?? null);
  return json as T;
}

function putWithProgress(url: string, blob: Blob, onProgress: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", "image/jpeg");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new RequestError(`Photo storage said ${xhr.status}.`, xhr.status, null)));
    // A browser blocked by the bucket's CORS rule also lands here: it looks like a network error.
    xhr.onerror = () => reject(new RequestError("Could not reach photo storage.", 0, "storage_unreachable"));
    xhr.ontimeout = () => reject(new RequestError("Upload timed out.", 0, null));
    xhr.timeout = 120_000;
    xhr.send(blob);
  });
}

async function withRetry<T>(fn: () => Promise<T>, baseDelayMs = 800): Promise<T> {
  let last: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (e instanceof RequestError && !e.retryable) break;
      if (attempt < MAX_ATTEMPTS) await sleep(baseDelayMs * 2 ** (attempt - 1));
    }
  }
  throw last instanceof Error ? last : new Error("Upload failed.");
}

/**
 * Uploads `files` into `batchId`. `onUpdate` receives the full state list whenever anything
 * changes. Resolves when every file is done, skipped or failed, or as soon as a problem that
 * applies to every photo is found. Failed files can be retried by calling this again with the
 * same files (finished ones are skipped).
 */
export async function uploadFiles(
  batchId: string,
  files: File[],
  onUpdate: (states: UploadState[]) => void,
  options: { itemId?: string; /** Tests only. */ retryBaseMs?: number } = {},
): Promise<UploadResult> {
  const retry = <T,>(fn: () => Promise<T>) => withRetry(fn, options.retryBaseMs);
  const states: UploadState[] = files.map((f) => ({ key: clientKeyFor(f), name: f.name, status: "queued", progress: 0 }));
  const emit = () => onUpdate(states.map((s) => ({ ...s })));
  let fatal: string | null = null;
  const stopAll = (message: string) => {
    fatal ??= message;
    for (const s of states) {
      if (s.status === "queued") {
        s.status = "failed";
        s.error = "Not started.";
      }
    }
  };
  emit();

  // Resume: ask the server which of these it already holds, and whether storage is set up at all.
  const done = new Set<string>();
  try {
    for (let i = 0; i < states.length; i += 500) {
      const keys = states.slice(i, i + 500).map((s) => s.key);
      const res = await retry(() => postJson<{ done: string[]; storage?: { ready: boolean } }>("/api/listing/photos/check", { batchId, clientKeys: keys }));
      res.done.forEach((k) => done.add(k));
      if (res.storage && !res.storage.ready) stopAll(STORAGE_NOT_SET_UP);
    }
  } catch {
    // If the check fails, upload everything; registering is idempotent on the server.
  }
  states.forEach((s) => {
    if (done.has(s.key)) {
      s.status = "skipped";
      s.progress = 100;
      s.error = undefined;
    }
  });
  emit();
  if (fatal) return { states, fatal };

  let next = 0;
  async function worker() {
    while (next < files.length && !fatal) {
      const i = next++;
      const file = files[i];
      const st = states[i];
      if (st.status !== "queued") continue;
      try {
        st.status = "processing";
        emit();
        const photo = await processPhoto(file);
        st.isSeparator = photo.isSeparator;

        st.status = "uploading";
        st.progress = 0;
        emit();
        await retry(async () => {
          const { uploadUrl } = await postJson<{ uploadUrl: string }>("/api/listing/photos/presign", { batchId, clientKey: st.key });
          await putWithProgress(uploadUrl, photo.blob, (pct) => {
            st.progress = pct;
            emit();
          });
        });

        st.status = "saving";
        emit();
        await retry(() =>
          postJson("/api/listing/photos", {
            batchId,
            clientKey: st.key,
            fileName: file.name,
            capturedAt: photo.capturedAt ? photo.capturedAt.toISOString() : null,
            fileModifiedAt: new Date(file.lastModified).toISOString(),
            width: photo.width,
            height: photo.height,
            isSeparator: photo.isSeparator,
            itemId: options.itemId ?? null,
          }),
        );
        st.status = "done";
        st.progress = 100;
      } catch (e) {
        st.status = "failed";
        st.error = e instanceof Error ? e.message : "Failed.";
        if (e instanceof RequestError && e.code === "storage_not_configured") stopAll(STORAGE_NOT_SET_UP);
      }
      emit();
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, worker));

  // Every attempted photo failed to reach storage: almost always the bucket's CORS rule.
  const attempted = states.filter((s) => s.status === "done" || s.status === "failed");
  if (!fatal && attempted.length >= 2 && attempted.every((s) => s.status === "failed" && s.error === "Could not reach photo storage.")) {
    fatal = "Your browser could not upload to photo storage. If your connection is fine, the bucket's CORS rule is probably missing. Open Whatnot Listings → Setup check to test it.";
  }
  emit();
  return { states, fatal };
}
