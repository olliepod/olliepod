// Browser-only upload manager: processes each photo, uploads it straight to B2 with a progress
// bar, retries on failure, and skips anything the server already has (resume). Every chunk the
// user selects joins the same batch. Never import this from server code.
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

const CONCURRENCY = 3;
const MAX_ATTEMPTS = 4;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error ?? `Request failed (${res.status}).`);
  return json as T;
}

function putWithProgress(url: string, blob: Blob, onProgress: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", "image/jpeg");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Storage said ${xhr.status}.`)));
    xhr.onerror = () => reject(new Error("Network error while uploading."));
    xhr.ontimeout = () => reject(new Error("Upload timed out."));
    xhr.timeout = 120_000;
    xhr.send(blob);
  });
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (attempt < MAX_ATTEMPTS) await sleep(800 * 2 ** (attempt - 1));
    }
  }
  throw last instanceof Error ? last : new Error("Upload failed.");
}

/**
 * Uploads `files` into `batchId`. `onUpdate` receives the full state list whenever anything
 * changes. Resolves when every file is done, skipped or failed. Failed files can be retried by
 * calling this again with the same files (finished ones are skipped).
 */
export async function uploadFiles(batchId: string, files: File[], onUpdate: (states: UploadState[]) => void, options: { itemId?: string } = {}): Promise<UploadState[]> {
  const states: UploadState[] = files.map((f) => ({ key: clientKeyFor(f), name: f.name, status: "queued", progress: 0 }));
  const emit = () => onUpdate(states.map((s) => ({ ...s })));
  emit();

  // Resume: ask the server which of these it already holds.
  const done = new Set<string>();
  try {
    for (let i = 0; i < states.length; i += 500) {
      const keys = states.slice(i, i + 500).map((s) => s.key);
      const res = await withRetry(() => postJson<{ done: string[] }>("/api/listing/photos/check", { batchId, clientKeys: keys }));
      res.done.forEach((k) => done.add(k));
    }
  } catch {
    // If the check fails, upload everything; registering is idempotent on the server.
  }
  states.forEach((s) => {
    if (done.has(s.key)) {
      s.status = "skipped";
      s.progress = 100;
    }
  });
  emit();

  let next = 0;
  async function worker() {
    while (next < files.length) {
      const i = next++;
      const file = files[i];
      const st = states[i];
      if (st.status === "skipped") continue;
      try {
        st.status = "processing";
        emit();
        const photo = await processPhoto(file);
        st.isSeparator = photo.isSeparator;

        st.status = "uploading";
        st.progress = 0;
        emit();
        await withRetry(async () => {
          const { uploadUrl } = await postJson<{ uploadUrl: string }>("/api/listing/photos/presign", { batchId, clientKey: st.key });
          await putWithProgress(uploadUrl, photo.blob, (pct) => {
            st.progress = pct;
            emit();
          });
        });

        st.status = "saving";
        emit();
        await withRetry(() =>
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
      }
      emit();
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, worker));
  return states;
}
