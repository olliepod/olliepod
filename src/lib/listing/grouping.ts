// Photo ordering and grouping (spec Phase 1 sections 2 and 3).

export interface SortablePhoto {
  id: string;
  capturedAt?: Date | string | null;
  fileModifiedAt?: Date | string | null;
  fileName?: string | null;
}

function time(v: Date | string | null | undefined): number | null {
  if (v == null) return null;
  const t = v instanceof Date ? v.getTime() : Date.parse(v);
  return Number.isNaN(t) ? null : t;
}

/** Missing values sort last. */
function cmpNullable(a: number | null, b: number | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Capture time, then file modified time, then filename (natural order, so IMG_2 < IMG_10). */
export function comparePhotos(a: SortablePhoto, b: SortablePhoto): number {
  return (
    cmpNullable(time(a.capturedAt), time(b.capturedAt)) ||
    cmpNullable(time(a.fileModifiedAt), time(b.fileModifiedAt)) ||
    collator.compare(a.fileName ?? "", b.fileName ?? "")
  );
}

export function sortPhotos<T extends SortablePhoto>(photos: readonly T[]): T[] {
  return [...photos].sort(comparePhotos);
}

export interface GroupablePhoto {
  id: string;
  isSeparator: boolean;
}

/**
 * An item is the run of photos between separator cards. Photos before the first
 * card form item 1. Repeated cards and empty groups are ignored. Separator
 * photos themselves belong to no group.
 */
export function groupPhotos<T extends GroupablePhoto>(ordered: readonly T[]): T[][] {
  const groups: T[][] = [];
  let current: T[] = [];
  for (const photo of ordered) {
    if (photo.isSeparator) {
      if (current.length) groups.push(current);
      current = [];
    } else {
      current.push(photo);
    }
  }
  if (current.length) groups.push(current);
  return groups;
}
