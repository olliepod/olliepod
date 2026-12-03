// Picks five varied items for the bake-off (Ollie asked Claude Code to choose). Pure.
// Hard cases first, so the models are tested where they usually fail: a busy print, hardware or
// distressing (denim, jackets), very dark, very light, then whatever adds a new garment type.

export interface PickableItem {
  id: string;
  typeKey: string | null;
  color: string | null;
  descPhrase: string | null;
  material: string | null;
}

const has = (i: PickableItem, words: RegExp) => words.test(`${i.color ?? ""} ${i.descPhrase ?? ""} ${i.material ?? ""}`.toLowerCase());

const RULES: { reason: string; test: (i: PickableItem) => boolean }[] = [
  { reason: "busy print", test: (i) => has(i, /floral|print|plaid|stripe|leopard|animal|paisley|polka|dot|check|gingham|graphic|camo|tie.?dye/) },
  { reason: "hardware or distressing", test: (i) => i.typeKey === "jeans" || i.typeKey === "jackets" || has(i, /denim|zip|button|distress|cutoff|ripped|lace.?up/) },
  { reason: "very dark", test: (i) => has(i, /\b(black|navy|charcoal|espresso|dark)\b/) },
  { reason: "very light", test: (i) => has(i, /\b(white|ivory|cream|off.?white|beige|ecru|light)\b/) },
];

export function pickSampleItems<T extends PickableItem>(items: readonly T[], count = 5): { item: T; reason: string }[] {
  const picked: { item: T; reason: string }[] = [];
  const used = new Set<string>();
  const take = (item: T, reason: string) => {
    picked.push({ item, reason });
    used.add(item.id);
  };
  for (const rule of RULES) {
    if (picked.length >= count) break;
    const hit = items.find((i) => !used.has(i.id) && rule.test(i));
    if (hit) take(hit, rule.reason);
  }
  // Then a garment type not yet covered, then anything left, in stack order.
  for (const i of items) {
    if (picked.length >= count) break;
    if (!used.has(i.id) && !picked.some((p) => p.item.typeKey === i.typeKey)) take(i, "another garment type");
  }
  for (const i of items) {
    if (picked.length >= count) break;
    if (!used.has(i.id)) take(i, "fills the set");
  }
  return picked;
}
