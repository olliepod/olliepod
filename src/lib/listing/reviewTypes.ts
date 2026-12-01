// Plain, serializable shape of an item for the review screen (no Decimal, no Date).
import type { AiReading } from "./aiSchema";

export interface ReviewPhoto {
  id: string;
  url: string;
  kind: string;
}

export interface ReviewItem {
  id: string;
  stackPosition: number;
  status: string;
  seriesCode: number | null;
  typeKey: string | null;
  isNwt: boolean;
  accessoryKind: "jewelry" | "accessory" | null;
  vintageKind: "true_vintage" | "y2k" | null;
  subCategory: string | null;
  condition: string | null;
  price: number | null;
  brand: string | null;
  sizeRaw: string | null;
  material: string | null;
  color: string | null;
  descPhrase: string | null;
  flaws: string | null;
  noFlaws: boolean;
  aiStatus: string;
  aiError: string | null;
  ai: AiReading | null;
  photos: ReviewPhoto[];
}
