"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { uploadFiles, type UploadState } from "@/lib/listing/clientUpload";
import { clientKeyFor } from "@/lib/listing/clientImage";
import {
  deleteItemAction,
  deletePhotoAction,
  groupNewAction,
  mergeItemsAction,
  movePhotoAction,
  regroupAllAction,
  reorderItemsAction,
  reorderUnassignedAction,
  splitItemAction,
  type ActionResult,
} from "../../actions";

export interface WorkspacePhoto {
  id: string;
  url: string;
  kind: string;
  fileName: string | null;
}
export interface WorkspaceItem {
  id: string;
  stackPosition: number;
  status: string;
  photos: WorkspacePhoto[];
}

function Thumb({ photo, size = 72 }: { photo: WorkspacePhoto; size?: number }) {
  return photo.url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={photo.url} alt={photo.fileName ?? "photo"} width={size} height={size} loading="lazy" draggable={false} className="rounded object-cover bg-neutral-100" style={{ width: size, height: size }} />
  ) : (
    <div className="rounded bg-neutral-100 text-[10px] text-neutral-400 flex items-center justify-center" style={{ width: size, height: size }}>
      no image
    </div>
  );
}

export default function BatchWorkspace({ batchId, locked, unassigned, items }: { batchId: string; locked: boolean; unassigned: WorkspacePhoto[]; items: WorkspaceItem[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string; setupLink?: boolean } | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [uploads, setUploads] = useState<UploadState[]>([]);
  const [uploading, setUploading] = useState(false);
  const lastFiles = useRef<File[]>([]);

  function act(fn: () => Promise<ActionResult>) {
    startTransition(async () => {
      const r = await fn();
      setNotice(r.ok ? (r.message ? { kind: "ok", text: r.message } : null) : { kind: "error", text: r.error });
      router.refresh();
    });
  }

  async function startUpload(files: File[]) {
    if (files.length === 0) return;
    lastFiles.current = files;
    setUploading(true);
    setNotice(null);
    setFatal(null);
    const result = await uploadFiles(batchId, files, setUploads);
    setUploading(false);
    setFatal(result.fatal);
    const failed = result.states.filter((s) => s.status === "failed").length;
    if (result.fatal) setNotice({ kind: "error", text: result.fatal, setupLink: true });
    else setNotice(failed ? { kind: "error", text: `${failed} photo${failed === 1 ? "" : "s"} did not upload. Tap “Retry failed” to try again.` } : { kind: "ok", text: "Upload finished." });
    router.refresh();
  }

  function retryFailed() {
    const failedKeys = new Set(uploads.filter((s) => s.status === "failed").map((s) => s.key));
    void startUpload(lastFiles.current.filter((f) => failedKeys.has(clientKeyFor(f))));
  }

  const counts = {
    done: uploads.filter((s) => s.status === "done" || s.status === "skipped").length,
    failed: uploads.filter((s) => s.status === "failed").length,
    separators: uploads.filter((s) => s.isSeparator).length,
  };

  // --- drag and drop -------------------------------------------------------
  const [overItem, setOverItem] = useState<string | null>(null);
  function onDropOnItem(e: React.DragEvent, item: WorkspaceItem, index?: number) {
    e.preventDefault();
    e.stopPropagation();
    setOverItem(null);
    const photoId = e.dataTransfer.getData("photo");
    const itemId = e.dataTransfer.getData("item");
    if (photoId) act(() => movePhotoAction(batchId, photoId, item.id, index));
    else if (itemId && itemId !== item.id) {
      const order = items.map((i) => i.id).filter((id) => id !== itemId);
      order.splice(order.indexOf(item.id), 0, itemId);
      act(() => reorderItemsAction(batchId, order));
    }
  }

  function moveItem(id: string, delta: number) {
    const order = items.map((i) => i.id);
    const at = order.indexOf(id);
    const to = at + delta;
    if (to < 0 || to >= order.length) return;
    order.splice(to, 0, order.splice(at, 1)[0]);
    act(() => reorderItemsAction(batchId, order));
  }

  function onDropUnassigned(e: React.DragEvent, beforeId: string) {
    e.preventDefault();
    const id = e.dataTransfer.getData("unassigned");
    if (!id || id === beforeId) return;
    const order = unassigned.map((p) => p.id).filter((x) => x !== id);
    order.splice(order.indexOf(beforeId), 0, id);
    act(() => reorderUnassignedAction(batchId, order));
  }

  return (
    <div className="flex flex-col gap-6">
      {notice && (
        <p role="status" className={`rounded-lg px-4 py-2 text-sm ${notice.kind === "error" ? "bg-red-50 text-red-700" : "bg-green-50 text-green-800"}`}>
          {notice.text}
          {notice.setupLink && (
            <>
              {" "}
              <Link href="/listing/setup" className="underline font-medium">
                Open Setup check
              </Link>
            </>
          )}
        </p>
      )}

      {!locked && (
        <section className="rounded-lg border border-neutral-200 p-4 flex flex-col gap-3">
          <div>
            <h2 className="text-sm font-semibold text-neutral-900">1. Upload photos</h2>
            <p className="text-xs text-neutral-500 mt-1">
              Pick as many photos as you like. You can upload in several rounds; each round joins this batch.
              Photos are shrunk and converted on your phone before they upload.
            </p>
          </div>
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={uploading}
            onChange={(e) => {
              void startUpload(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
            className="text-sm"
          />
          {uploads.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="text-xs text-neutral-600">
                {counts.done} of {uploads.length} done{counts.separators > 0 && ` · ${counts.separators} separator card${counts.separators === 1 ? "" : "s"} found`}
                {counts.failed > 0 && <span className="text-red-600"> · {counts.failed} failed</span>}
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100">
                <div className="h-full bg-[#a83c8f] transition-all" style={{ width: `${(counts.done / uploads.length) * 100}%` }} />
              </div>
              {!fatal && <ul className="max-h-40 overflow-y-auto text-xs text-neutral-600 flex flex-col gap-0.5">
                {uploads
                  .map((s, i) => ({ s, i }))
                  .filter(({ s }) => s.status !== "done" && s.status !== "skipped")
                  .slice(0, 40)
                  .map(({ s, i }) => (
                    <li key={`${i}-${s.key}`} className={s.status === "failed" ? "text-red-600" : ""}>
                      {s.name}: {s.status === "uploading" ? `uploading ${s.progress}%` : s.status === "failed" ? `failed (${s.error})` : s.status}
                    </li>
                  ))}
              </ul>}
              {counts.failed > 0 && !uploading && !fatal && (
                <button type="button" onClick={retryFailed} className="self-start rounded-full border border-[#a83c8f] px-4 py-1.5 text-xs text-[#a83c8f]">
                  Retry failed
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {unassigned.length > 0 && (
        <section className="rounded-lg border border-neutral-200 p-4 flex flex-col gap-3">
          <div>
            <h2 className="text-sm font-semibold text-neutral-900">2. New photos ({unassigned.length})</h2>
            <p className="text-xs text-neutral-500 mt-1">
              Sorted by when they were taken. Drag to reorder, then group them. Separator cards are shown with a pink border and split the photos into items.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {unassigned.map((p) => (
              <div
                key={p.id}
                draggable={!locked}
                onDragStart={(e) => e.dataTransfer.setData("unassigned", p.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => onDropUnassigned(e, p.id)}
                className={`relative ${p.kind === "SEPARATOR" ? "ring-2 ring-[#ff7ac6] rounded" : ""}`}
              >
                <Thumb photo={p} />
                {!locked && (
                  <button type="button" aria-label="Delete photo" onClick={() => act(() => deletePhotoAction(batchId, p.id))} className="absolute -right-1 -top-1 h-5 w-5 rounded-full bg-white text-xs text-red-600 shadow">
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>
          {!locked && (
            <button type="button" disabled={pending || uploading} onClick={() => act(() => groupNewAction(batchId))} className="self-start rounded-full bg-[#a83c8f] px-5 py-2 text-sm font-medium text-white disabled:opacity-50">
              Group into items
            </button>
          )}
        </section>
      )}

      {items.length > 0 && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-neutral-900">3. Items ({items.length})</h2>
            <div className="flex gap-3 text-xs">
              {!locked && (
                <button
                  type="button"
                  onClick={() => confirm("Throw away these groups and regroup every photo from scratch?") && act(() => regroupAllAction(batchId))}
                  className="text-neutral-500 underline"
                >
                  Regroup everything
                </button>
              )}
              <Link href={`/listing/batches/${batchId}/review`} className="rounded-full bg-[#a83c8f] px-4 py-1.5 font-medium text-white">
                Next: read tags and review
              </Link>
            </div>
          </div>
          <p className="text-xs text-neutral-500">
            Each row is one item, in stack order. Drag a photo onto another item to move it, drag the handle to reorder items, or use the buttons.
          </p>
          <ol className="flex flex-col gap-3">
            {items.map((item, idx) => (
              <li
                key={item.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOverItem(item.id);
                }}
                onDragLeave={() => setOverItem(null)}
                onDrop={(e) => onDropOnItem(e, item)}
                className={`rounded-lg border p-3 ${overItem === item.id ? "border-[#a83c8f] bg-[#fff5fb]" : "border-neutral-200"}`}
              >
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  {!locked && (
                    <span draggable onDragStart={(e) => e.dataTransfer.setData("item", item.id)} className="cursor-grab select-none text-neutral-400" title="Drag to reorder" aria-hidden="true">
                      ⠿
                    </span>
                  )}
                  <span className="text-sm font-semibold text-neutral-900">Item {item.stackPosition}</span>
                  <span className="text-xs text-neutral-500">{item.photos.length} photo{item.photos.length === 1 ? "" : "s"}</span>
                  {!locked && (
                    <span className="ml-auto flex flex-wrap gap-3 text-xs">
                      <button type="button" disabled={idx === 0} onClick={() => moveItem(item.id, -1)} className="text-neutral-500 disabled:opacity-30">↑ up</button>
                      <button type="button" disabled={idx === items.length - 1} onClick={() => moveItem(item.id, 1)} className="text-neutral-500 disabled:opacity-30">↓ down</button>
                      {idx > 0 && (
                        <button type="button" onClick={() => act(() => mergeItemsAction(batchId, item.id, items[idx - 1].id))} className="text-neutral-500 underline">
                          Merge into item {items[idx - 1].stackPosition}
                        </button>
                      )}
                      <button type="button" onClick={() => confirm(`Delete item ${item.stackPosition} and its photos?`) && act(() => deleteItemAction(batchId, item.id))} className="text-red-600 underline">
                        Delete item
                      </button>
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {item.photos.map((p, pi) => (
                    <div
                      key={p.id}
                      draggable={!locked}
                      onDragStart={(e) => e.dataTransfer.setData("photo", p.id)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => onDropOnItem(e, item, pi)}
                      className="relative flex flex-col items-center gap-1"
                    >
                      <Thumb photo={p} />
                      {!locked && (
                        <div className="flex gap-2 text-[11px]">
                          {pi > 0 && (
                            <button type="button" onClick={() => act(() => splitItemAction(batchId, item.id, p.id))} className="text-neutral-500 underline">
                              split here
                            </button>
                          )}
                          <button type="button" onClick={() => act(() => deletePhotoAction(batchId, p.id))} className="text-red-600">
                            delete
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
