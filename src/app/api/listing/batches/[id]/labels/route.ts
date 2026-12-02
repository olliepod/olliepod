import { labelsPdf } from "@/lib/labels/pdf";
import { labelErrorResponse, pdfResponse } from "@/lib/labels/response";
import { batchLabelPages } from "@/lib/labels/server";

// "Print all" / "Reprint all" (spec Phase 2 section 2): one 2 x 1 in page per item, in stack order,
// HOLD where an item was not approved. Behind the login (proxy.ts).
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const { pages, title } = await batchLabelPages(id);
    return pdfResponse(await labelsPdf(pages, title), `${title}.pdf`);
  } catch (e) {
    return labelErrorResponse(e);
  }
}
