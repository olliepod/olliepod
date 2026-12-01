"use client";

export default function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="mt-3 rounded-full bg-[#a83c8f] px-5 py-2 text-sm font-medium text-white">
      Print
    </button>
  );
}
