import { separatorCardPdf } from "@/lib/labels/pdf";
import { pdfResponse } from "@/lib/labels/response";

// Separator card PDF (spec Phase 2 section 4): US Letter, a 6.5 in OLLIEPOD:NEXT QR code and NEXT ITEM.
export async function GET() {
  return pdfResponse(await separatorCardPdf(), "OlliePod-separator-card.pdf");
}
