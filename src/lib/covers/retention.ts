// Rules for deleting photos (spec Phase 6 section 5). Pure, so they are tested on their own.
// Nothing is deleted unless every check passes.

export interface OriginalsCheck {
  /** The item is live on Whatnot (pushed). */
  pushed: boolean;
  /** The app read the product back from Whatnot and its cover is a Whatnot-hosted copy. */
  whatnotCopyVerified: boolean;
}

export function canDeleteOriginals(c: OriginalsCheck): { ok: true } | { ok: false; reason: string } {
  if (!c.pushed) return { ok: false, reason: "The item is not on Whatnot yet." };
  if (!c.whatnotCopyVerified) return { ok: false, reason: "Whatnot's own copy of the photo has not been verified." };
  return { ok: true };
}

export const KEEP_GENERATED_DAYS_AFTER_SALE = 30;

/** A generated cover may be deleted only once the item has been sold for 30 days. */
export function canDeleteGenerated(soldAt: Date | null, now: Date = new Date()): boolean {
  if (!soldAt) return false;
  return now.getTime() - soldAt.getTime() >= KEEP_GENERATED_DAYS_AFTER_SALE * 24 * 60 * 60 * 1000;
}
