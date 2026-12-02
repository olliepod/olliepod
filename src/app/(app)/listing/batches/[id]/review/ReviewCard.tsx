"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CONDITIONS, ITEM_TYPES, SERIES, categoryFor, itemTypeByKey, suggestedPrice } from "@/lib/listing/catalog";
import { buildDescription } from "@/lib/listing/description";
import { changeAccessoryKind, changeNwt, changeSeries, changeType, changeVintageKind, diffState, type CardState } from "@/lib/listing/itemDefaults";
import { mapSize } from "@/lib/listing/size";
import { buildTitle } from "@/lib/listing/title";
import type { ReviewItem } from "@/lib/listing/reviewTypes";
import { approvalProblems } from "@/lib/listing/validate";
import { uploadFiles } from "@/lib/listing/clientUpload";
import { deletePhotoAction } from "../../../actions";
import { approveItemAction, saveItemAction, unapproveItemAction } from "./actions";

interface TextFields {
  brand: string;
  sizeRaw: string;
  material: string;
  color: string;
  descPhrase: string;
  flaws: string;
  noFlaws: boolean;
}

const chip = (on: boolean, accent = false) =>
  `rounded-full border px-3 py-1 text-xs ${on ? "border-[#a83c8f] bg-[#a83c8f] text-white" : accent ? "border-[#a83c8f] text-[#a83c8f] ring-2 ring-[#ffd0ec]" : "border-neutral-300 text-neutral-700"}`;

const input = "w-full rounded border border-neutral-300 px-2 py-1.5 text-sm disabled:bg-neutral-50 disabled:text-neutral-500";

export default function ReviewCard({ batchId, item, locked, titleMax, brandUppercase }: { batchId: string; item: ReviewItem; locked: boolean; titleMax: number; brandUppercase: boolean }) {
  const router = useRouter();
  const approved = item.status !== "DRAFT";
  const disabled = locked || approved;

  const [card, setCard] = useState<CardState>({
    seriesCode: item.seriesCode,
    typeKey: item.typeKey,
    isNwt: item.isNwt,
    accessoryKind: item.accessoryKind,
    vintageKind: item.vintageKind,
    subCategory: item.subCategory,
    condition: item.condition,
    price: item.price,
  });
  const [text, setText] = useState<TextFields>({
    brand: item.brand ?? "",
    sizeRaw: item.sizeRaw ?? "",
    material: item.material ?? "",
    color: item.color ?? "",
    descPhrase: item.descPhrase ?? "",
    flaws: item.flaws ?? "",
    noFlaws: item.noFlaws,
  });
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);

  // When AI results arrive (a refresh), fill fields that are still empty here.
  const seenAi = useRef(item.aiStatus);
  useEffect(() => {
    if (seenAi.current !== item.aiStatus && item.aiStatus === "DONE") {
      setText((t) => ({
        ...t,
        brand: t.brand || item.brand || "",
        sizeRaw: t.sizeRaw || item.sizeRaw || "",
        material: t.material || item.material || "",
        color: t.color || item.color || "",
        descPhrase: t.descPhrase || item.descPhrase || "",
      }));
    }
    seenAi.current = item.aiStatus;
  }, [item]);

  // --- saving ---------------------------------------------------------------
  const pending = useRef<Record<string, unknown>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function flush(): Promise<boolean> {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const patch = pending.current;
    if (Object.keys(patch).length === 0) return true;
    pending.current = {};
    setSaveState("saving");
    const r = await saveItemAction(item.id, patch);
    if (!r.ok) {
      pending.current = { ...patch, ...pending.current };
      setSaveState("error");
      setError(r.error);
      return false;
    }
    setError(null);
    setSaveState("saved");
    return true;
  }

  function queue(patch: Record<string, unknown>) {
    pending.current = { ...pending.current, ...patch };
    setSaveState("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 700);
  }

  // Save anything still pending when the card goes away (e.g. navigating off the page).
  useEffect(() => () => void (Object.keys(pending.current).length && saveItemAction(item.id, pending.current)), [item.id]);

  function updateCard(next: CardState) {
    queue(diffState(card, next) as Record<string, unknown>);
    setCard(next);
  }

  function setField<K extends keyof TextFields>(key: K, value: TextFields[K], extra: Record<string, unknown> = {}) {
    setText((t) => ({ ...t, [key]: value }));
    queue({ [key]: value, ...extra });
  }

  // --- derived --------------------------------------------------------------
  const size = useMemo(() => mapSize({ raw: text.sizeRaw, brand: text.brand, typeKey: card.typeKey }), [text.sizeRaw, text.brand, card.typeKey]);
  const title = useMemo(
    () => buildTitle({ number: "###", isNwt: card.isNwt, brand: text.brand, size: size.display, descPhrase: text.descPhrase, brandUppercase, maxLength: titleMax }),
    [card.isNwt, text.brand, size.display, text.descPhrase, brandUppercase, titleMax],
  );
  const description = useMemo(
    () => buildDescription({ isNwt: card.isNwt, size: size.display, material: text.material, typeKey: card.typeKey, flaws: text.flaws, noFlaws: text.noFlaws }),
    [card.isNwt, size.display, text.material, card.typeKey, text.flaws, text.noFlaws],
  );
  const category = categoryFor(card.seriesCode, card.accessoryKind);
  const conditionList = category ? CONDITIONS[category.family].allowed : [];
  const suggestion = suggestedPrice(card.seriesCode, card.typeKey);
  const photoCount = item.photos.filter((p) => p.kind !== "SEPARATOR").length;
  const currentProblems = approvalProblems({
    seriesCode: card.seriesCode,
    typeKey: card.typeKey,
    sizeRaw: text.sizeRaw,
    descPhrase: text.descPhrase,
    flaws: text.flaws,
    noFlaws: text.noFlaws,
    price: card.price,
    condition: card.condition,
    subCategory: card.subCategory,
    accessoryKind: card.accessoryKind,
    photoCount,
  });
  const sizePhoto = item.photos.find((p) => p.kind === "SIZE_TAG");
  const materialPhoto = item.photos.find((p) => p.kind === "MATERIAL_TAG");
  const ai = item.ai;
  const aiType = ai?.item_type ?? null;

  // --- actions --------------------------------------------------------------
  async function approve() {
    setBusy(true);
    setProblems([]);
    if (!(await flush())) return setBusy(false);
    const r = await approveItemAction(batchId, item.id);
    if (!r.ok) setProblems(r.problems);
    else router.refresh();
    setBusy(false);
  }

  async function unapprove() {
    setBusy(true);
    const r = await unapproveItemAction(batchId, item.id);
    if (!r.ok) setError(r.error);
    router.refresh();
    setBusy(false);
  }

  async function addPhoto(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    const { states, fatal } = await uploadFiles(batchId, [file], () => {}, { itemId: item.id });
    setUploading(false);
    if (fatal) setError(fatal);
    else if (states[0]?.status === "failed") setError(`Photo did not upload: ${states[0].error}`);
    router.refresh();
  }

  return (
    <article className={`rounded-lg border p-4 flex flex-col gap-4 ${approved ? "border-green-300 bg-green-50/40" : "border-neutral-200"}`}>
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold text-neutral-900">Item {item.stackPosition}</h2>
        {approved && <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs text-green-800">{item.status === "APPROVED" ? "Approved" : item.status.toLowerCase()}</span>}
        {item.aiStatus === "RUNNING" && <span className="text-xs text-neutral-500">AI reading…</span>}
        {item.aiStatus === "FAILED" && <span className="text-xs text-red-600">AI could not read this one{item.aiError ? `: ${item.aiError}` : ""}</span>}
        <span className="ml-auto text-xs text-neutral-400">{saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved" : saveState === "error" ? "Not saved" : ""}</span>
      </header>

      {/* Photos, with the AI-read tag values beside the tag photos */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          {item.photos.map((p) => (
            <div key={p.id} className="relative">
              {p.url ? (
                <a href={p.url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={p.kind} loading="lazy" className={`h-20 w-20 rounded object-cover ${p.kind === "COVER" ? "ring-2 ring-[#a83c8f]" : ""}`} />
                </a>
              ) : (
                <div className="h-20 w-20 rounded bg-neutral-100" />
              )}
              <span className="absolute bottom-0 left-0 rounded-tr bg-black/60 px-1 text-[10px] text-white">{p.kind === "SIZE_TAG" ? "size tag" : p.kind === "MATERIAL_TAG" ? "care tag" : p.kind === "COVER" ? "cover" : ""}</span>
              {!disabled && (
                <button
                  type="button"
                  aria-label="Delete photo"
                  onClick={async () => {
                    await deletePhotoAction(batchId, p.id);
                    router.refresh();
                  }}
                  className="absolute -right-1 -top-1 h-5 w-5 rounded-full bg-white text-xs text-red-600 shadow"
                >
                  ×
                </button>
              )}
            </div>
          ))}
          {!disabled && (
            <label className="flex h-20 w-20 cursor-pointer flex-col items-center justify-center rounded border border-dashed border-neutral-300 text-center text-[11px] text-neutral-500">
              {uploading ? "Uploading…" : "Add or retake"}
              <input type="file" accept="image/*" capture="environment" className="hidden" disabled={uploading} onChange={(e) => void addPhoto(e.target.files?.[0])} />
            </label>
          )}
        </div>

        {ai && (
          <div className="grid gap-2 sm:grid-cols-2">
            <div className={`rounded border p-2 text-xs ${sizePhoto ? "border-amber-300 bg-amber-50" : "border-red-200 bg-red-50"}`}>
              <div className="font-medium text-neutral-800">Size tag</div>
              {sizePhoto ? (
                <>
                  <div>
                    AI read: <strong>{ai.size ?? "couldn't read it"}</strong>
                  </div>
                  {ai.size && text.sizeRaw && ai.size.trim() !== text.sizeRaw.trim() && <div className="text-amber-800">You changed this to “{text.sizeRaw}”.</div>}
                  <div className="text-neutral-500">Check it against the tag photo.</div>
                </>
              ) : (
                <div className="text-red-700">No size tag photo found. Type the size yourself.</div>
              )}
            </div>
            <div className={`rounded border p-2 text-xs ${materialPhoto ? "border-amber-300 bg-amber-50" : "border-neutral-200 bg-neutral-50"}`}>
              <div className="font-medium text-neutral-800">Care tag</div>
              {materialPhoto ? (
                <>
                  <div>
                    AI read: <strong>{ai.material ?? "couldn't read it"}</strong>
                  </div>
                  <div className="text-neutral-500">Check it against the tag photo.</div>
                </>
              ) : (
                <div className="text-neutral-600">No care tag photo found. Leave material blank or type it.</div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Series */}
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-neutral-600">Series</span>
        <div className="flex flex-wrap gap-1.5">
          {SERIES.map((s) => (
            <button key={s.code} type="button" disabled={disabled} onClick={() => updateCard(changeSeries(card, s.code))} className={chip(card.seriesCode === s.code)}>
              {s.code === 0 ? "000" : s.code} {s.name}
            </button>
          ))}
        </div>
      </div>

      {/* Type */}
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-neutral-600">Item type {aiType && !card.typeKey && <span className="text-[#a83c8f]">(AI suggests {itemTypeByKey(aiType)?.label})</span>}</span>
        <div className="flex flex-wrap gap-1.5">
          {ITEM_TYPES.map((t) => (
            <button key={t.key} type="button" disabled={disabled} onClick={() => updateCard(changeType(card, t.key))} className={chip(card.typeKey === t.key, aiType === t.key && card.typeKey !== t.key)}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Series-specific choices */}
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={card.isNwt} disabled={disabled} onChange={(e) => updateCard(changeNwt(card, e.target.checked))} />
          New with tags
        </label>
        {card.seriesCode === 200 && (
          <span className="flex items-center gap-2">
            <span className="text-neutral-600">Required:</span>
            <button type="button" disabled={disabled} onClick={() => updateCard(changeVintageKind(card, "true_vintage"))} className={chip(card.vintageKind === "true_vintage")}>
              True Vintage
            </button>
            <button type="button" disabled={disabled} onClick={() => updateCard(changeVintageKind(card, "y2k"))} className={chip(card.vintageKind === "y2k")}>
              Y2K
            </button>
          </span>
        )}
        {card.seriesCode === 900 && (
          <span className="flex items-center gap-2">
            <span className="text-neutral-600">Jewelry or accessory?</span>
            <button type="button" disabled={disabled} onClick={() => updateCard(changeAccessoryKind(card, "jewelry"))} className={chip(card.accessoryKind === "jewelry")}>
              Jewelry
            </button>
            <button type="button" disabled={disabled} onClick={() => updateCard(changeAccessoryKind(card, "accessory"))} className={chip(card.accessoryKind === "accessory")}>
              Accessory
            </button>
          </span>
        )}
        {category && card.seriesCode !== 200 && category.subCategories.length > 1 && (
          <label className="flex items-center gap-1.5">
            Sub-category
            <select value={card.subCategory ?? ""} disabled={disabled} onChange={(e) => updateCard({ ...card, subCategory: e.target.value })} className="rounded border border-neutral-300 px-1 py-0.5">
              {category.subCategories.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {/* Fields */}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs text-neutral-600">
          Brand (leave blank if none)
          <input className={input} value={text.brand} disabled={disabled} onChange={(e) => setField("brand", e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-neutral-600">
          Size, as on the tag
          <input className={`${input} ${size.flagged && text.sizeRaw ? "border-amber-400 bg-amber-50" : ""} ${!text.sizeRaw ? "border-red-300" : ""}`} value={text.sizeRaw} disabled={disabled} onChange={(e) => setField("sizeRaw", e.target.value)} />
          {text.sizeRaw && (
            <span className={size.flagged ? "text-amber-700" : "text-neutral-500"}>
              Prints as: <strong>{size.display}</strong>
              {size.flagged && ` — check this one (${size.reason})`}
            </span>
          )}
        </label>
        <label className="flex flex-col gap-1 text-xs text-neutral-600">
          Material
          <input className={input} value={text.material} disabled={disabled} onChange={(e) => setField("material", e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-neutral-600">
          Color
          <input className={input} value={text.color} disabled={disabled} onChange={(e) => setField("color", e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-neutral-600 sm:col-span-2">
          Short description (color and item, like “Black Maxi Dress”)
          <input className={input} value={text.descPhrase} disabled={disabled} onChange={(e) => setField("descPhrase", e.target.value)} />
        </label>
        <div className="flex flex-col gap-1 text-xs text-neutral-600 sm:col-span-2">
          <span>Flaws (required)</span>
          <div className="flex gap-2">
            <input
              className={input}
              placeholder="e.g. small stain on left sleeve"
              value={text.flaws}
              disabled={disabled || text.noFlaws}
              onChange={(e) => setField("flaws", e.target.value, { noFlaws: false })}
            />
            <button
              type="button"
              disabled={disabled}
              onClick={() => (text.noFlaws ? setField("noFlaws", false) : setField("noFlaws", true))}
              className={`${chip(text.noFlaws)} whitespace-nowrap`}
            >
              No flaws
            </button>
          </div>
        </div>
        <label className="flex flex-col gap-1 text-xs text-neutral-600">
          Starting bid ($, whole dollars){suggestion != null && <span className="text-neutral-400"> (suggested ${suggestion})</span>}
          {suggestion == null && (card.seriesCode === 100 || card.seriesCode === 200) && <span className="text-amber-700"> (type your own price)</span>}
          <input
            className={`${input} ${card.price == null ? "border-red-300" : ""}`}
            inputMode="numeric"
            value={card.price ?? ""}
            disabled={disabled}
            onChange={(e) => {
              const n = e.target.value.replace(/\D/g, "");
              updateCard({ ...card, price: n === "" ? null : Number(n) });
            }}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-neutral-600">
          Condition
          <select className={input} value={card.condition ?? ""} disabled={disabled || !category} onChange={(e) => updateCard({ ...card, condition: e.target.value })}>
            {!category && <option value="">Pick a series first</option>}
            {conditionList.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>

      {/* Preview */}
      <div className="rounded border border-neutral-200 bg-white p-3 text-sm">
        <div className="text-xs text-neutral-500">Title preview (the number is added when the batch is finalized)</div>
        <div className="mt-1 font-medium text-neutral-900 break-words">{title.title}</div>
        <div className={`mt-1 text-xs ${title.overLimit ? "text-red-600" : title.shortened ? "text-amber-700" : "text-neutral-500"}`}>
          {title.title.length} / {titleMax} characters{title.shortened && " · description shortened to fit"}
          {title.overLimit && " · too long even without a description"}
        </div>
        <pre className="mt-2 whitespace-pre-wrap font-sans text-xs text-neutral-700">{description || "(nothing yet)"}</pre>
      </div>

      {/* Approve */}
      <footer className="flex flex-wrap items-center gap-3">
        {!locked &&
          (approved ? (
            item.status === "APPROVED" && (
              <button type="button" disabled={busy} onClick={unapprove} className="rounded-full border border-neutral-300 px-4 py-1.5 text-xs text-neutral-700">
                Un-approve
              </button>
            )
          ) : (
            <button type="button" disabled={busy} onClick={approve} className="rounded-full bg-[#a83c8f] px-5 py-1.5 text-xs font-medium text-white disabled:opacity-50">
              Approve
            </button>
          ))}
        {!approved && currentProblems.length > 0 && <span className="text-xs text-neutral-500">Still needed: {currentProblems.join(" ")}</span>}
        {problems.length > 0 && <span className="text-xs text-red-600">{problems.join(" ")}</span>}
        {error && <span className="text-xs text-red-600">{error}</span>}
      </footer>
    </article>
  );
}
