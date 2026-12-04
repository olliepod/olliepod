/* eslint-disable @typescript-eslint/no-explicit-any -- test double: request bodies are untyped JSON */
// An in-memory stand-in for the Whatnot Seller API, as a `fetch`. Used by tests only: it behaves like the
// real API did in Phase 0 (docs/WHATNOT_API_NOTES.md): products have no variant/price fields on create,
// one variant is created automatically, media is ingested later, publishing needs an auction call, and
// `GET /products` has no external_id filter.
//
// It validates the same things the real API refused in Phase 0, so a wrong request body fails a test.

import { WhatnotClient } from "./client";

export interface FakeProduct {
  id: string;
  title: string;
  description: string | null;
  external_id: string | null;
  category: { id: string };
  attributes: { id: string; value: string }[];
  media: { id: string; url: string; alt: string | null; source?: string }[];
  pendingMedia: { url: string; alt: string | null }[];
  dimension_profile: { id: string };
  hazardous_material: string | null;
  transaction_type: string | null;
  shows: string[];
  variant: { id: string; sku: string | null; external_id: string | null; price: string | null; quantity: number };
  created_at: string;
}

export interface FakeCall {
  method: string;
  path: string;
  body: unknown;
}

interface Failure {
  method: string;
  pathPattern: RegExp;
  status: number;
  body: unknown;
  times: number;
}

export class FakeWhatnot {
  products = new Map<string, FakeProduct>();
  calls: FakeCall[] = [];
  profiles = [
    { id: "3726209", name: "Reduced", weight: { value: 15, unit: "ounce" }, dimensions: null, ownership: "seller", active: true },
    { id: "2596629", name: "10 ITEMS", weight: { value: 8, unit: "ounce" }, dimensions: null, ownership: "seller", active: true },
  ];
  shows: { id: string; title: string; status: string; visibility: string; scheduled_start_at: string | null; ended_at: string | null }[] = [
    { id: "show-1", title: "OlliePod TEST 1", status: "scheduled", visibility: "private", scheduled_start_at: "2026-12-10T18:00:00Z", ended_at: null },
    { id: "show-2", title: "OlliePod TEST 2", status: "scheduled", visibility: "private", scheduled_start_at: "2026-12-11T18:00:00Z", ended_at: null },
  ];
  /** Products that were already in the seller's catalog before the test (the real one has 5,000+). */
  /** When true (the default) Whatnot loads a product's pending photos the first time it is read, like the real ~2 second delay. */
  ingestOnRead = true;
  /** Set to hold photos back entirely, as if Whatnot could not fetch them. */
  holdMedia = false;
  private nextId = 700_000_001;
  private nextVariant = 1;
  private failures: Failure[] = [];
  private inventoryKeys = new Map<string, number>();

  readonly fetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const path = url.pathname.replace("/seller-api/rest/v2", "") + url.search;
    const method = (init?.method ?? "GET").toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    this.calls.push({ method, path, body });
    const fail = this.failures.find((f) => f.times > 0 && f.method === method && f.pathPattern.test(path));
    if (fail) {
      fail.times--;
      return json(fail.status, fail.body);
    }
    return this.handle(method, url.pathname.replace("/seller-api/rest/v2", ""), url.searchParams, body);
  };

  client(): WhatnotClient {
    return new WhatnotClient({ token: "test", fetchImpl: this.fetch, sleep: async () => {}, minIntervalMs: 0, maxRetries: 1 });
  }

  /** The next `times` requests matching method and path fail with this status and body. */
  failNext(method: string, pathPattern: RegExp, status: number, body: unknown = { type: "server-error", title: "Server error", status }, times = 1) {
    this.failures.push({ method, pathPattern, status, body, times });
  }

  /** Whatnot ingests images some seconds after create. Tests call this to let that happen. */
  ingestMedia() {
    for (const p of this.products.values()) {
      for (const m of p.pendingMedia) p.media.push({ id: String(this.nextId++), url: `https://images.whatnot.com/${p.id}/${p.media.length}.jpg`, alt: m.alt, source: m.url });
      p.pendingMedia = [];
    }
  }

  callsTo(method: string, pathPattern: RegExp) {
    return this.calls.filter((c) => c.method === method && pathPattern.test(c.path));
  }

  byExternalId(externalId: string) {
    return [...this.products.values()].filter((p) => p.external_id === externalId);
  }

  /** A product that already exists in the seller's catalog (for scans and crash recovery). */
  seed(p: Partial<FakeProduct> & { title: string }): FakeProduct {
    const id = String(this.nextId++);
    const prod: FakeProduct = {
      id,
      description: null,
      external_id: null,
      category: { id: "146" },
      attributes: [],
      media: [],
      pendingMedia: [],
      dimension_profile: { id: "3726209" },
      hazardous_material: null,
      transaction_type: null,
      shows: [],
      variant: { id: `v-${this.nextVariant++}`, sku: null, external_id: null, price: null, quantity: 0 },
      created_at: new Date().toISOString(),
      ...p,
    };
    this.products.set(id, prod);
    return prod;
  }

  private publicProduct(p: FakeProduct) {
    return {
      id: p.id,
      title: p.title,
      description: p.description,
      external_id: p.external_id,
      category: p.category,
      attributes: p.attributes,
      media: p.media.map(({ id, url, alt }) => ({ id, url, alt })),
      dimension_profile: p.dimension_profile,
      hazardous_material: p.hazardous_material,
    };
  }

  private publicVariant(p: FakeProduct) {
    const v = p.variant;
    return {
      id: v.id,
      product_id: p.id,
      sku: v.sku,
      external_id: v.external_id,
      price: v.price == null ? null : { amount: String(Number(v.price)), currency: "USD" },
      inventory: { available_quantity: v.quantity },
    };
  }

  private handle(method: string, path: string, query: URLSearchParams, body: any): Response {
    let m: RegExpMatchArray | null;

    if (method === "GET" && path === "/shipping/dimension_profiles") return json(200, { data: this.profiles, next_cursor: null });

    if (method === "GET" && path === "/shows") {
      const status = query.get("status") ?? "scheduled";
      return json(200, { data: this.shows.filter((s) => s.status === status), next_cursor: null });
    }

    if (method === "POST" && path === "/products") {
      if (!body?.title || !body?.category?.id || !body?.dimension_profile?.id) return json(422, { detail: [{ loc: ["body"], msg: "title, category and dimension_profile are required", type: "missing" }] });
      for (const k of Object.keys(body)) {
        if (!["title", "description", "external_id", "category", "attributes", "options", "media", "dimension_profile", "hazardous_material"].includes(k)) {
          return json(422, { detail: [{ loc: ["body", k], msg: "Extra inputs are not permitted", type: "extra_forbidden" }] });
        }
      }
      if (!this.profiles.some((p) => p.id === body.dimension_profile.id)) return json(422, { type: "invalid-parameter", title: "Invalid parameter", status: 422, detail: "unknown dimension profile" });
      const p = this.seed({
        title: body.title,
        description: body.description ?? null,
        external_id: body.external_id ?? null,
        category: { id: body.category.id },
        attributes: body.attributes ?? [],
        pendingMedia: (body.media ?? []).map((x: { url: string; alt?: string }) => ({ url: x.url, alt: x.alt ?? null })),
        dimension_profile: { id: body.dimension_profile.id },
        hazardous_material: body.hazardous_material ?? null,
      });
      return json(201, { ...this.publicProduct(p), media: [] });
    }

    if (method === "GET" && path === "/products") {
      const limit = Number(query.get("limit") ?? 10);
      const start = Number(query.get("cursor") ?? 0);
      const all = [...this.products.values()];
      const slice = all.slice(start, start + limit);
      return json(200, { data: slice.map((p) => this.publicProduct(p)), next_cursor: start + limit < all.length ? String(start + limit) : null });
    }

    if ((m = path.match(/^\/products\/(\d+)$/))) {
      const p = this.products.get(m[1]);
      if (!p) return json(404, { type: "product-not-found", title: "Product not found", status: 404 });
      if (method === "GET") {
        if (this.ingestOnRead && !this.holdMedia && p.pendingMedia.length) this.ingestMedia();
        return json(200, this.publicProduct(p));
      }
      if (method === "DELETE") {
        this.products.delete(p.id);
        return new Response(null, { status: 204 });
      }
      if (method === "PATCH") {
        if (body.title === "") return json(422, { type: "invalid-parameter", title: "Invalid parameter", status: 422, detail: "Value error, title cannot be blank", param: "title" });
        if (p.shows.some((s) => this.shows.find((x) => x.id === s)?.status === "live")) {
          return json(422, { type: "field-not-editable", title: "Field not editable", status: 422, detail: "The product is in a live show.", param: "title" });
        }
        for (const k of ["title", "description", "external_id", "attributes", "hazardous_material"] as const) if (body[k] !== undefined) (p as any)[k] = body[k];
        if (body.category) p.category = { id: body.category.id };
        if (body.dimension_profile) p.dimension_profile = { id: body.dimension_profile.id };
        if (body.media) p.pendingMedia.push(...body.media.map((x: { url: string; alt?: string }) => ({ url: x.url, alt: x.alt ?? null })));
        return json(200, this.publicProduct(p));
      }
    }

    if ((m = path.match(/^\/products\/(\d+)\/variants$/))) {
      const p = this.products.get(m[1]);
      if (!p) return json(404, { type: "product-not-found", title: "Product not found", status: 404 });
      if (method === "GET") return json(200, { data: [this.publicVariant(p)], next_cursor: null });
      if (method === "PATCH") {
        const results = (body.variants ?? []).map((v: { id: string; sku?: string; external_id?: string; price?: { amount: string } }) => {
          if (v.id !== p.variant.id) return { id: v.id, error: { title: "variant not found" } };
          if (v.sku !== undefined) p.variant.sku = v.sku;
          if (v.external_id !== undefined) p.variant.external_id = v.external_id;
          if (v.price) p.variant.price = v.price.amount;
          return this.publicVariant(p);
        });
        return json(207, { variants: results });
      }
    }

    if (method === "POST" && path === "/inventory/set") {
      const results = (body.items ?? []).map((it: { variant_id: string; quantity: number; idempotency_key: string }) => {
        const p = [...this.products.values()].find((x) => x.variant.id === it.variant_id);
        if (!p) return { variant_id: it.variant_id, idempotency_key: it.idempotency_key, status: "failed", warnings: [] };
        if (this.inventoryKeys.has(it.idempotency_key)) return { variant_id: it.variant_id, idempotency_key: it.idempotency_key, status: "already_applied", warnings: [] };
        const previous = p.variant.quantity;
        p.variant.quantity = it.quantity;
        this.inventoryKeys.set(it.idempotency_key, it.quantity);
        return { variant_id: it.variant_id, idempotency_key: it.idempotency_key, status: "applied", previous_quantity: previous, new_quantity: it.quantity, warnings: [] };
      });
      return json(207, { results });
    }

    if ((m = path.match(/^\/merchandising\/products\/(\d+)$/)) && method === "POST") {
      const p = this.products.get(m[1]);
      if (!p) return json(404, { type: "product-not-found", title: "Product not found", status: 404 });
      if (body.transaction_type) {
        const missing: string[] = [];
        if (!p.variant.price) missing.push("price");
        if (p.variant.quantity < 1) missing.push("inventory");
        if (!p.description) missing.push("description");
        if (p.media.length === 0) missing.push("image");
        if (missing.length) return json(422, { type: "publish-requirements", title: "Cannot publish", status: 422, detail: `Missing: ${missing.join(", ")}`, errors: missing });
        p.transaction_type = body.transaction_type;
      }
      if (body.shows) {
        if (!p.transaction_type) return json(422, { type: "not-published", title: "Not published", status: 422, detail: "Publish the product first." });
        for (const id of body.shows.show_ids) {
          if (body.shows.strategy === "ADD" && !p.shows.includes(id)) p.shows.push(id);
          if (body.shows.strategy === "REMOVE") p.shows = p.shows.filter((s) => s !== id);
        }
      }
      return json(200, { product_id: p.id, transaction_type: p.transaction_type, reserved_for_live: true, sudden_death: false });
    }

    return json(404, { type: "not-found", title: `No such route ${method} ${path}`, status: 404 });
  }
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
