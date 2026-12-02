import { NextRequest } from "next/server";
import { labelsPdf } from "@/lib/labels/pdf";
import { labelErrorResponse, pdfResponse } from "@/lib/labels/response";
import { singleLabelPage } from "@/lib/labels/server";

// "Reprint one" (spec Phase 2 section 2): ?q= an item number (501, 501A) or a barcode ID (OP000001).
// Voided barcode IDs are refused with a reason.
export async function GET(request: NextRequest) {
  try {
    const { page, title } = await singleLabelPage(request.nextUrl.searchParams.get("q") ?? "");
    return pdfResponse(await labelsPdf([page], title), `${title}.pdf`);
  } catch (e) {
    return labelErrorResponse(e);
  }
}
