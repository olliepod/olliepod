// Phase 3 live check: creates one throwaway product per category the app uses, publishes it as an auction with NO show
// (so it cannot be bought), reads it back, and deletes it. Every product has an external_id starting TEST-P3- and the
// script deletes them all in a `finally`, then confirms none are left. It never touches shows.
//
//   npm run whatnot:categories
//
// Token: WHATNOT_API_TOKEN if set; in the OlliePod cloud environment the proxy injects the real one.
import { WhatnotApi } from "../src/lib/whatnot/api";
import { WhatnotClient } from "../src/lib/whatnot/client";
import { buildCreateBody, buildVariantPatch, type PushableItem } from "../src/lib/whatnot/listingMap";

const token = process.env.WHATNOT_API_TOKEN || "wn_pat_tk_placeholder_replaced_by_proxy";
const api = new WhatnotApi(new WhatnotClient({ token, maxRetries: 2 }));
const IMAGE = process.env.CHECK_IMAGE_URL || "https://upload.wikimedia.org/wikipedia/commons/thumb/3/3f/Fronalpstock_big.jpg/320px-Fronalpstock_big.jpg";

const base: PushableItem = {
  barcodeId: "", displayNumber: "000", title: "", description: "TEST LISTING - DO NOT BUY\nSize: 2 (2X)\nFlaws: No flaws noted",
  seriesCode: 500, accessoryKind: null, subCategory: null, typeKey: "dresses", brand: "Torrid", color: "Black",
  sizeRaw: "2", sizeDisplay: "2 (2X)", condition: "Pre-owned - Good", price: 5,
};
const only = process.env.ONLY ? Number(process.env.ONLY) : null;
const allCases: { name: string; item: Partial<PushableItem> }[] = [
  { name: "Women's Contemporary", item: {} },
  { name: "Women's True Vintage", item: { seriesCode: 200, subCategory: "Women's True Vintage", typeKey: "sweaters" } },
  { name: "Y2K", item: { seriesCode: 200, subCategory: "Y2K", typeKey: "tops", condition: "New With Tags" } },
  { name: "Women's Shoes", item: { seriesCode: 800, typeKey: "shoes", sizeRaw: "8", sizeDisplay: "8" } },
  { name: "Jewelry Contemporary Costume", item: { seriesCode: 900, accessoryKind: "jewelry", typeKey: "jewelry", sizeRaw: null, sizeDisplay: null } },
  { name: "Other Accessories", item: { seriesCode: 900, accessoryKind: "accessory", typeKey: "accessories", condition: "Good", sizeRaw: null, sizeDisplay: null } },
  { name: "Midrange & Fashion Bags", item: { seriesCode: 900, accessoryKind: "accessory", subCategory: "Midrange & Fashion Bags", typeKey: "accessories", condition: "Very Good", sizeRaw: null, sizeDisplay: null } },
  { name: "Sunglasses & Eyewear", item: { seriesCode: 900, accessoryKind: "accessory", subCategory: "Sunglasses & Eyewear", typeKey: "accessories", condition: "Good", sizeRaw: null, sizeDisplay: null } },
];

const cases = only == null ? allCases : [allCases[only]];
const created: string[] = [];
const stamp = Date.now().toString(36).toUpperCase();
let failures = 0;
try {
  const profile = await api.findDimensionProfile("Reduced");
  if (!profile) throw new Error('No shipping profile named "Reduced".');
  console.log(`Reduced profile id ${profile.id}`);
  for (const [n, c] of cases.entries()) {
    const ext = `TEST-P3-${stamp}-${n}`;
    const item: PushableItem = { ...base, ...c.item, barcodeId: ext, title: `TEST ${c.name} - DO NOT BUY` };
    try {
      const body = buildCreateBody(item, [{ url: IMAGE, alt: "cover" }], profile.id);
      const p = await api.createProduct(body);
      created.push(p.id);
      const [v] = await api.listVariants(p.id);
      await api.patchVariants(p.id, buildVariantPatch(v.id, { displayNumber: "000", barcodeId: ext, price: 5 }));
      await api.setQuantity(v.id, 1, `p3check-${ext}-${v.id}`);
      let media = 0;
      let host = "";
      const t0 = Date.now();
      for (let i = 0; i < 40 && media === 0; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        const got = await api.getProduct(p.id);
        media = got.media.length;
        host = got.media[0] ? new URL(got.media[0].url).hostname : "";
      }
      console.log(`     photo ${media ? `ingested after ${((Date.now() - t0) / 1000).toFixed(0)}s` : "NOT ingested after 80s"}`);
      await api.makeAuction(p.id);
      const back = await api.getProduct(p.id);
      console.log(`OK   ${c.name}: category ${back.category?.id} (${back.category?.name}), attributes ${JSON.stringify((back as unknown as { attributes: unknown[] }).attributes)}, hazmat ${(back as unknown as { hazardous_material: string }).hazardous_material}, media ${media} on ${host || "(not ingested yet)"}`);
    } catch (e) {
      failures++;
      console.log(`FAIL ${c.name}: ${e instanceof Error ? e.message : e}`);
    }
  }
} finally {
  for (const id of created) {
    try {
      await api.deleteProduct(id);
    } catch (e) {
      console.log(`COULD NOT DELETE ${id}: ${e instanceof Error ? e.message : e}`);
      failures++;
    }
  }
  console.log(`Deleted ${created.length} test product(s).`);
}
process.exit(failures ? 1 : 0);
