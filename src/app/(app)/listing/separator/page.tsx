import QRCode from "qrcode";
import PrintButton from "./PrintButton";

export const dynamic = "force-static";

// Printable separator card (spec Phase 1 section 2). The QR code reads exactly OLLIEPOD:NEXT.
export default async function SeparatorPage() {
  const svg = await QRCode.toString("OLLIEPOD:NEXT", { type: "svg", errorCorrectionLevel: "H", margin: 2, width: 560 });
  return (
    <div className="flex flex-col items-center gap-6">
      <div className="print:hidden max-w-xl text-center">
        <h1 className="page-title text-xl">Separator card</h1>
        <p className="text-sm text-neutral-500 mt-1">
          Print this on plain paper. Photograph it between items so the app knows where one item ends and the
          next begins. Fill the photo with the card.
        </p>
        <div className="mt-3 flex justify-center gap-3">
          <PrintButton />
          <a href="/api/listing/separator-card" target="_blank" rel="noreferrer" className="mt-3 rounded-full border border-[#a83c8f] px-5 py-2 text-sm text-[#a83c8f]">
            Open as PDF
          </a>
        </div>
      </div>
      <div className="flex flex-col items-center gap-4 bg-white p-8 print:p-0">
        <div className="w-[560px] max-w-full" dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="text-6xl font-black tracking-wide text-black">NEXT ITEM</p>
      </div>
    </div>
  );
}
