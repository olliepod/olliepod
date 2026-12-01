import Link from "next/link";
import { notFound } from "next/navigation";
import { getBatchWithItems } from "@/lib/listing/server";
import { getReviewSettings } from "@/lib/listing/review";
import { listingPhotoUrl } from "@/lib/storage";
import { AiReadingSchema } from "@/lib/listing/aiSchema";
import type { ReviewItem } from "@/lib/listing/reviewTypes";
import ReviewList from "./ReviewList";

export const dynamic = "force-dynamic";

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getBatchWithItems(id);
  if (!data) notFound();
  const settings = await getReviewSettings();

  const items: ReviewItem[] = await Promise.all(
    data.items.map(async (i) => {
      const reading = (i.aiJson as { reading?: unknown } | null)?.reading;
      const parsed = reading ? AiReadingSchema.safeParse(reading) : null;
      return {
        id: i.id,
        stackPosition: i.stackPosition,
        status: i.status,
        seriesCode: i.seriesCode,
        typeKey: i.typeKey,
        isNwt: i.isNwt,
        accessoryKind: (i.accessoryKind as ReviewItem["accessoryKind"]) ?? null,
        vintageKind: (i.vintageKind as ReviewItem["vintageKind"]) ?? null,
        subCategory: i.subCategory,
        condition: i.condition,
        price: i.price,
        brand: i.brand,
        sizeRaw: i.sizeRaw,
        material: i.material,
        color: i.color,
        descPhrase: i.descPhrase,
        flaws: i.flaws,
        noFlaws: i.noFlaws,
        aiStatus: i.aiStatus,
        aiError: i.aiError,
        ai: parsed?.success ? parsed.data : null,
        photos: await Promise.all(
          i.photos.map(async (p) => ({ id: p.id, kind: p.kind, url: await listingPhotoUrl(p.b2Key).catch(() => "") })),
        ),
      };
    }),
  );

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href={`/listing/batches/${id}`} className="text-xs text-[#a83c8f] underline">
          ← Back to photos and groups
        </Link>
        <h1 className="page-title text-xl mt-1">Review: {data.batch.name ?? data.batch.createdAt.toLocaleDateString()}</h1>
      </div>
      <ReviewList batchId={id} locked={data.batch.status !== "OPEN"} items={items} titleMax={settings.titleMaxLength} brandUppercase={settings.brandUppercase} />
    </div>
  );
}
