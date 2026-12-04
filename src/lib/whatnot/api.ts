// Typed calls to the Whatnot Seller API that Phase 3 uses. Every shape here was verified live in
// Phase 0 (docs/WHATNOT_API_NOTES.md). The client does the throttling (10 req/s) and the 429/5xx retries.

import { WhatnotApiError, WhatnotClient } from "./client";
import { AUCTION_BODY, buildQuantityBody, showsBody } from "./listingMap";

export interface WnMedia {
  id?: string | null;
  url: string;
  alt?: string | null;
}

export interface WnProduct {
  id: string;
  title: string;
  external_id: string | null;
  media: WnMedia[];
  category?: { id: string; name?: string | null };
  dimension_profile?: { id: string; name?: string } | null;
}

export interface WnVariant {
  id: string;
  product_id: string;
  sku: string | null;
  external_id: string | null;
  price: { amount: string; currency: string } | null;
  inventory?: { available_quantity: number };
}

export interface WnShowInfo {
  id: string;
  title: string;
  status: string;
  visibility?: string;
  scheduled_start_at?: string | null;
  ended_at?: string | null;
}

interface Page<T> {
  data: T[];
  next_cursor: string | null;
}

export interface InventoryResult {
  results: { variant_id: string; status: string; previous_quantity?: number; new_quantity?: number }[];
}

export class WhatnotApi {
  constructor(readonly client: WhatnotClient) {}

  // ---- Shipping ----------------------------------------------------------

  /** The seller's shipping profile with this name (case-insensitive). Null when there is none. */
  async findDimensionProfile(name: string): Promise<{ id: string; name: string } | null> {
    let cursor: string | null = null;
    do {
      const page: Page<{ id: string; name: string; active?: boolean }> = await this.client.request("GET", `/shipping/dimension_profiles?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      const hit = page.data.find((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase() && p.active !== false);
      if (hit) return { id: hit.id, name: hit.name };
      cursor = page.next_cursor;
    } while (cursor);
    return null;
  }

  // ---- Products ----------------------------------------------------------

  createProduct(body: unknown): Promise<WnProduct> {
    return this.client.request("POST", "/products", body);
  }

  getProduct(id: string): Promise<WnProduct> {
    return this.client.request("GET", `/products/${id}`);
  }

  /** Null when Whatnot no longer has the product (404), so a deleted product can be recreated. */
  async getProductOrNull(id: string): Promise<WnProduct | null> {
    const res = await this.client.raw<WnProduct>("GET", `/products/${id}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new WhatnotApiError("GET", `/products/${id}`, res as never);
    return res.body;
  }

  updateProduct(id: string, body: unknown): Promise<WnProduct> {
    return this.client.request("PATCH", `/products/${id}`, body);
  }

  async deleteProduct(id: string): Promise<void> {
    await this.client.request("DELETE", `/products/${id}`);
  }

  /**
   * Walks the seller's whole product list. There is no external_id filter (docs/WHATNOT_API_NOTES.md), so this is how an
   * existing product is found. ~100 requests per 5,000 products. `visit` returns false to stop early.
   */
  async scanProducts(visit: (p: WnProduct) => boolean | void, pageSize = 50): Promise<number> {
    let cursor: string | null = null;
    let seen = 0;
    do {
      const page: Page<WnProduct> = await this.client.request("GET", `/products?limit=${pageSize}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      for (const p of page.data) {
        seen++;
        if (visit(p) === false) return seen;
      }
      cursor = page.next_cursor;
    } while (cursor);
    return seen;
  }

  // ---- Variants and stock ------------------------------------------------

  async listVariants(productId: string): Promise<WnVariant[]> {
    const page: Page<WnVariant> = await this.client.request("GET", `/products/${productId}/variants`);
    return page.data;
  }

  /** `PATCH /products/{id}/variants` answers 207; a rejected variant is reported in the body, not as an HTTP error. */
  async patchVariants(productId: string, body: { variants: unknown[] }): Promise<void> {
    const res = await this.client.raw<{ variants?: { error?: unknown; errors?: unknown }[] }>("PATCH", `/products/${productId}/variants`, body);
    if (!res.ok) throw new WhatnotApiError("PATCH", `/products/${productId}/variants`, res as never);
    const bad = (res.body?.variants ?? []).find((v) => v.error || v.errors);
    if (bad) throw new Error(`Whatnot refused the variant: ${JSON.stringify(bad.error ?? bad.errors).slice(0, 300)}`);
  }

  /** Sets the available quantity to an absolute number. A retried idempotency key reports `already_applied`. */
  async setQuantity(variantId: string, quantity: number, idempotencyKey: string): Promise<void> {
    const res = await this.client.raw<InventoryResult>("POST", "/inventory/set", buildQuantityBody(variantId, quantity, idempotencyKey));
    if (!res.ok) throw new WhatnotApiError("POST", "/inventory/set", res as never);
    const r = res.body?.results?.[0];
    if (r && r.status !== "applied" && r.status !== "already_applied") throw new Error(`Whatnot did not set the quantity (${r.status}).`);
  }

  // ---- Selling format and shows -----------------------------------------

  /** The first call that sets a format publishes the draft. Auctions are always reserved for live. */
  makeAuction(productId: string): Promise<unknown> {
    return this.client.request("POST", `/merchandising/products/${productId}`, AUCTION_BODY);
  }

  addToShow(productId: string, showId: string): Promise<unknown> {
    return this.client.request("POST", `/merchandising/products/${productId}`, showsBody("ADD", [showId]));
  }

  removeFromShow(productId: string, showId: string): Promise<unknown> {
    return this.client.request("POST", `/merchandising/products/${productId}`, showsBody("REMOVE", [showId]));
  }

  async listShows(status: "scheduled" | "live" | "stopped" | "ended" | "cancelled", max = 100): Promise<WnShowInfo[]> {
    const out: WnShowInfo[] = [];
    let cursor: string | null = null;
    do {
      const page: Page<WnShowInfo> = await this.client.request("GET", `/shows?status=${status}&limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      out.push(...page.data);
      cursor = page.next_cursor;
    } while (cursor && out.length < max);
    return out.slice(0, max);
  }
}
