// On-screen label (spec Phase 2: "generated in the browser as SVG so it prints sharp"). Drawn from the
// same shapes as the PDF (src/lib/labels/layout.ts), at 2 x 1 inch proportions.
import { PAGE_H, PAGE_W, shapesFor, toSvgY, type LabelPage } from "@/lib/labels/layout";

export default function LabelSvg({ page, width = 192, title }: { page: LabelPage; width?: number; title?: string }) {
  const shapes = shapesFor(page);
  return (
    <svg
      viewBox={`0 0 ${PAGE_W} ${PAGE_H}`}
      width={width}
      height={(width * PAGE_H) / PAGE_W}
      role="img"
      aria-label={title ?? (page.kind === "item" ? `Label ${page.number}, ${page.barcodeId}` : page.kind === "hold" ? `${page.word ?? "HOLD"} ${page.stackPosition}` : "Label")}
      className="rounded border border-neutral-300 bg-white"
      shapeRendering="crispEdges"
    >
      {shapes.rects.map((r, i) =>
        r.stroke ? (
          <rect key={i} x={r.x} y={toSvgY(r.y, r.h)} width={r.w} height={r.h} fill="none" stroke="black" strokeWidth={r.stroke} />
        ) : (
          <rect key={i} x={r.x} y={toSvgY(r.y, r.h)} width={r.w} height={r.h} fill="black" />
        ),
      )}
      {shapes.texts.map((t, i) => (
        <text key={i} x={t.cx} y={toSvgY(t.baseline)} fontSize={t.size} fontWeight={700} fontFamily="Helvetica, Arial, sans-serif" textAnchor="middle" fill="black">
          {t.text}
        </text>
      ))}
    </svg>
  );
}
