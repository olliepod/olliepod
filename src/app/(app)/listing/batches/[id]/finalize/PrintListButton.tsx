"use client";

export default function PrintListButton() {
  return (
    <button type="button" onClick={() => window.print()} className="rounded-full border border-neutral-300 px-4 py-1.5 text-xs text-neutral-700">
      Print list
    </button>
  );
}
