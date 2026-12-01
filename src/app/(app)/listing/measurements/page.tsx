import Link from "next/link";
import MeasurementsForm from "./MeasurementsForm";

export default function MeasurementsPage() {
  return (
    <div className="flex flex-col gap-6 max-w-4xl">
      <div>
        <Link href="/listing" className="text-xs text-[#a83c8f] underline">
          ← Whatnot listings
        </Link>
        <h1 className="page-title text-xl mt-1">Measurements</h1>
        <p className="text-sm text-neutral-500 mt-1">
          Type, or use the microphone on your keyboard, a line per item such as “503 PTP 24 length 30. 412 PTP 22 waist 20 length 26.”
          Scan a label into the box to add that item&apos;s number. You see a preview before anything changes.
        </p>
      </div>
      <MeasurementsForm />
    </div>
  );
}
