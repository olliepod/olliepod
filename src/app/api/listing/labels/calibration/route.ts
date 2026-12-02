import { labelsPdf } from "@/lib/labels/pdf";
import { calibrationPages } from "@/lib/labels/layout";
import { pdfResponse } from "@/lib/labels/response";

// Calibration sheet (spec Phase 2 section 3): a ruler page with the Chrome print settings, then five
// sample labels (TEST1-TEST5, which can never match a real item).
export async function GET() {
  return pdfResponse(await labelsPdf(calibrationPages(), "OlliePod label calibration"), "OlliePod-label-calibration.pdf");
}
