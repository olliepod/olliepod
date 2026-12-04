# Whatnot Seller API — verified notes

Verified against the live API with Ollie's personal access token during Phase 0 (started 2026-12-01).
Trust this file over the public docs. Each fact says how it was verified: **live** (real call, response
shown) or **docs** (OpenAPI `2.0.0` at `https://developers.whatnot.com/api-reference/openapi.json`, not
yet exercised). Seller-identifying values (user id, username) are left out on purpose.

Status: Phase 0 steps 1–7 done (2026-12-01). Phase 3 added the category, attribute, publish and photo facts below (2026-12-04, **live**). Still open: edits during a **live** show, the post-show state of unsold items, and image ingest from a **B2** link (see the end).

## Basics

| Fact | Value | Source |
| --- | --- | --- |
| Base URL | `https://api.whatnot.com/seller-api/rest/v2` | live |
| Auth | `Authorization: Bearer wn_pat_tk_…` (personal access token). Webhook secrets (`wn_wh_…`) do **not** work for API calls: 401 `unauthenticated`. | live |
| Scopes | Products use the **inventory** scopes: `read:inventory` / `write:inventory` (create, update, delete products and variants, dimension profiles). Plus `write:merchandising`, `read:shows`, `read:orders`, `read:reports`, `read:shipments`. Write includes read. | docs |
| Rate limit | 10 req/s per seller per app. Headers on every counted response: `ratelimit-limit: 10, 10;w=1`, `ratelimit-remaining: 9`, `ratelimit-reset: 1`. 429 adds `Retry-After` (seconds). A 401 carries no rate-limit headers. | live (headers), docs (429) |
| Errors | RFC 9457 `application/problem+json` with `type`, `title`, `status`, `detail`, often `param`. Example below. Body-shape validation errors are `{ "detail": [{ "loc", "msg", "type" }] }`. | live |
| Request id | Send `X-Request-ID` to set your own; quote it to Whatnot support. | docs |
| Pagination | `limit` (max 50), `cursor`, `reverse`. Response `{ "data": [...], "next_cursor": "…" | null }`. | live |

```json
// PATCH /products/{id} with {"title": ""}  → 422
{"type":"invalid-parameter","title":"Invalid parameter","status":422,"detail":"Value error, title cannot be blank","param":"title"}
```

### Cloud session networking

- The default cloud environment blocked `api.whatnot.com` and `developers.whatnot.com` (proxy 403). The **OlliePod** environment allows them, plus `api.anthropic.com`, `api.vercel.com` and `vercel.com`. Backblaze B2 and Neon hosts are **not** allowed yet (exact hostnames unknown).
- The Whatnot token is a network secret on the OlliePod environment: the proxy injects it, the session never sees it. Scripts send a placeholder token.
- Node's built-in `fetch` ignores `HTTPS_PROXY`; run probe scripts with `NODE_USE_ENV_PROXY=1` (done by `npm run whatnot:probe`), otherwise the request skips the proxy and gets 401.

## Accounts and lookups

**`GET /users/me`** (live) → 200 with `id`, `username`, `display_name`, `image`, `seller_currency` (`"USD"`), `country_code`, `can_go_live` (`true`).

**`GET /shipping/dimension_profiles`** (live). Ollie's profile is named **`Reduced`** (not all caps), so match the name case-insensitively:

```json
{"data":[
  {"id":"3726209","name":"Reduced","weight":{"value":15,"unit":"ounce"},"dimensions":null,"ownership":"seller","active":true},
  {"id":"2596629","name":"10 ITEMS","weight":{"value":8,"unit":"ounce"},"dimensions":null,"ownership":"seller","active":true}
],"next_cursor":null}
```

Only the seller's own active profiles are listed. Whatnot-owned presets (e.g. `123059` "0-1 oz") do not appear here but do appear on products.

**`GET /shows?status=scheduled`** (live) → `id` (UUID), `title`, `url`, `description`, `status` (`scheduled|live|stopped|ended|cancelled`), `visibility` (`public|private`), `scheduled_start_at`, `ended_at`, `thumbnail`, `created_at`, `updated_at`. Default status filter is `scheduled`.

## Categories, attributes and conditions

There is **no taxonomy or attribute endpoint**. Categories are a public file (github.com/Whatnot-Inc/product-taxonomy, `data/taxonomy.json`); attribute ids are not in the docs. The ids below were learned by reading all 5,000 of Ollie's existing products (live):

| Category (as `category.id`) | id | Count in Ollie's catalog |
| --- | --- | --- |
| Women's Contemporary | `146` | 4568 |
| Women's True Vintage | `659` | 60 |
| Y2K | `658` | 12 |
| Other Accessories | `240` | 11 |
| Women's Shoes | `1842` | 4 |
| Other Women's Fashion | `147` | 3 |
| Vintage & Antique Jewelry | `397` | 1 |

The rest were read from the taxonomy file and each confirmed live with a test product in Phase 3 (see "Phase 3 additions" below).

| Attribute | id | Values seen |
| --- | --- | --- |
| Condition (women's fashion) | `73` | `Pre-owned - Excellent`, `New With Tags`, `Pre-owned - Good`, `New with Defects`, `Pre-owned - Fair` |
| Condition (another category family, probably accessories/shoes) | `49268` | `New Without Tags`, `New With Tags` |
| Size | `74` | free text, e.g. `2X`, `18`, `3XL` |
| Brand | `80` | free text, e.g. `Torrid` |
| Type | `75` | `Bottoms`, `Dresses`, `Tops`, `Sweaters`, `Intimates & Shapewear`, `Jumpsuits`, `Outerwear`, `Sets`, `Shoes`, … |
| Color | `972` | `Black`, `Pink`, … |

Condition is a category attribute, not a product field. Women's Fashion condition values match the CSV template strings in the spec exactly (`Pre-owned - Good` was accepted on create, live).

## Creating a listing (verified sequence)

A listing takes **four calls**. `POST /products` has **no** variant, sku, price, quantity, condition or cost fields.

### 1. `POST /products` (live, 201)

```json
{
  "title": "000 | TEST | TORRID | 2 (2X) PTP 24\" | Black Maxi Dress",
  "description": "TEST LISTING - DO NOT BUY\nCondition: Pre-owned - Good\nSize: 2 (2X)\nMaterial: 95% polyester, 5% spandex\nMeasurements (inches): PTP 24, Waist 20, Hips 26, Length 30\nFlaws: No flaws noted",
  "external_id": "TEST-0001",
  "category": {"id": "146"},
  "attributes": [{"id": "73", "value": "Pre-owned - Good"}, {"id": "80", "value": "Torrid"}, {"id": "74", "value": "2X"}],
  "media": [{"url": "https://images.whatnot.com/…", "alt": "cover"}],
  "dimension_profile": {"id": "3726209"}
}
```

Response 201, `Location: /seller-api/rest/v2/products/693174749`:

```json
{"id":"693174749","title":"000 | TEST | …","external_id":"TEST-0001",
 "url":"https://www.whatnot.com/dashboard/inventory/…",
 "category":{"id":"146","name":"Women's Contemporary"},
 "attributes":[{"id":"73","name":"Condition","value":"Pre-owned - Good"},{"id":"74","name":"Size","value":"2X"},{"id":"80","name":"Brand","value":"Torrid"}],
 "options":[],"media":[],
 "dimension_profile":{"id":"3726209","name":"Reduced","weight":{"value":15,"unit":"ounce"},"dimensions":null,"ownership":"seller","active":true},
 "hazardous_material":null,"created_at":"2026-12-01T21:45:15.032Z","updated_at":"2026-12-01T21:45:15.032Z"}
```

- The **REDUCED profile attaches by id**: `{"dimension_profile": {"id": "3726209"}}`.
- `external_id` max 150 chars on the product. None of Ollie's 5,000 existing products has one, so no collisions.
- **Media is a list of URLs**, and ingest is **asynchronous**. `media` is `[]` in the 201 response. A GET a few seconds later shows `[{"id":"2248207771","url":"https://images.whatnot.com/…","alt":"cover"}]`.
- **Whatnot keeps its own copy**: the media gets a new id and an `images.whatnot.com` URL. Phase 6 must still confirm the copy survives deleting the source before any B2 original is deleted.
- Not yet tested: a URL from a **B2** object (public or presigned). A plain public URL works (see Phase 3 additions); the Setup page has a check for B2.

### 2. Variant: `PATCH /products/{id}/variants` (live, 207)

Whatnot auto-creates one variant with `sku`, `external_id` and `price` set to null and `available_quantity` 0. Read its id with `GET /products/{id}/variants`, then:

```json
{"variants":[{"id":"d559940a-b0be-4bcd-9a22-997c319887e7","sku":"TEST-0001","external_id":"TEST-0001","price":{"amount":"12.00","currency":"USD"}}]}
```

Response 207:

```json
{"variants":[{"id":"d559940a-…","product_id":"693174749","sku":"TEST-0001","external_id":"TEST-0001",
  "price":{"amount":"12","currency":"USD"},
  "pricing":{"buy_it_now":{"price":{"amount":"12","currency":"USD"}},"auction":{"start_price":{"amount":"12","currency":"USD"}}},
  "inventory":{"available_quantity":0}, "...": "…"}]}
```

- **Start price:** the variant `price` field is the only writable price. Set before any sale format, it fills **both** `pricing.buy_it_now.price` and `pricing.auction.start_price`. `pricing` is read-only.
- Prices are whole currency units sent as strings (`"12.00"` → stored `"12"`).
- Up to 10 variants per call. Without `allow_partial_updates`, one bad variant rejects the batch.

### 3. Quantity: `POST /inventory/set` (live, 207)

```json
{"items":[{"variant_id":"d559940a-…","quantity":1,"idempotency_key":"phase0-test-0001-set-1"}]}
```
→ `{"results":[{"variant_id":"d559940a-…","idempotency_key":"phase0-test-0001-set-1","status":"applied","previous_quantity":0,"new_quantity":1,"warnings":[]}]}`

The same call resets 000A to 1000 in Phase 3. A retried key reports `already_applied`.

### 4. Sale format: `POST /merchandising/products/{id}` (live, 200)

`{"transaction_type":"auction"}` → `{"product_id":"693174749","transaction_type":"auction","reserved_for_live":true,"sudden_death":false}`

- The first merchandising call that sets a format **publishes the draft**. Per the docs, publishing needs: every variant priced, inventory, a description, an image, each required category attribute, and dimensions where the market requires them. All missing items come back together in `errors`. Our product passed.
- Auctions are always `reserved_for_live: true`. An auction with no show is "not purchasable anywhere". Phase 0 published the test product this way, deliberately without a show.
- `sudden_death` is an undocumented response field (false by default).
- There is no "offers" setting in the API.
- `GET /merchandising/products/{id}` → `{"transaction_type":"auction","reserved_for_live":true,"sudden_death":false,"active_in_shows":false}`. `GET /merchandising/products/{id}/shows` lists only upcoming or live shows (not ended or cancelled), from the 250 most recent show assignments.
- Show membership: `{"shows":{"strategy":"ADD|REMOVE|REPLACE","show_ids":[…up to 25 UUIDs]}}`. ADD and REMOVE verified live (see Shows below); REPLACE is docs only. Adding to a show that is not among the seller's next upcoming shows "is applied in the background".

## Editing

`PATCH /products/{id}` (live, product published as an auction, not in any show):

- Title and description changes return 200 and are applied immediately.
- **No title length limit in the API**: a 339-character title was stored and returned in full, and 500 characters were accepted. Ollie's longest existing title is 134 characters. The limit that matters is how titles display to buyers, so the app enforces its own limit as a setting (see DECISIONS.md).
- An empty title → 422 `invalid-parameter`, `param: "title"`.
- **`hazardous_material` is writable** although missing from the documented `UpdateProductRequest`: `{"hazardous_material":"not_hazardous"}` → 200, and a GET returns `not_hazardous`. A bad value → 422 `"Input should be 'not_hazardous', 'standard' or 'lithium_battery'"`. Not yet tried on `POST /products`; if it is refused there, push sends it in a follow-up PATCH.
- Fields that can't be edited in the product's current state fail with 422 `field-not-editable` (variants: `variant_not_editable`) (docs). Edits while the product is in a **live** show are still to be tested in step 5.

## No cost field

There is no cost or cost-of-goods field on products, variants or merchandising (docs, full schema search). Cost per item stays in the app only, as the spec allows.

## Products list has no external_id filter

`GET /products` supports only `limit`, `cursor` and `reverse`. Phase 3 push idempotency therefore relies on the app storing the Whatnot product id. Before any create, a missing id is double-checked by scanning products for the `external_id`. Phase 3 design is in DECISIONS.md.

## Orders (docs, for Phase 5)

An order item carries `product_external_id`, `variant_external_id`, `product_id`, `variant_id`, `unit_price`, `quantity`, and `purchased_item` (`title`, `description`, `sku` as they were at purchase).

## Shows: add, edit, move, delete (live, two private scheduled test shows)

All calls below returned 200 unless noted. Request bodies go to `POST /merchandising/products/{id}`.

| Step | Request | Result |
| --- | --- | --- |
| Add to show 1 | `{"shows":{"strategy":"ADD","show_ids":["<TEST 1>"]}}` | `active_in_shows: true`, product's shows = [TEST 1]. Immediate for a show among the next upcoming ones. |
| Add again | same | 200, no change: **duplicate ADD is a no-op** (still one show). The show builder still warns, but a double add is harmless. |
| Edit in scheduled show | `PATCH /products/{id}` title + description; `PATCH /products/{id}/variants` price 12 → 13 | Both applied (200 / 207). `pricing.auction.start_price` became 13. |
| Remove | `{"shows":{"strategy":"REMOVE","show_ids":["<TEST 1>"]}}` | `active_in_shows: false`, shows = []. Product stays `auction`, `reserved_for_live: true`, quantity 1, all fields intact. |
| Re-list | `{"shows":{"strategy":"ADD","show_ids":["<TEST 2>"]}}` | `active_in_shows: true`, shows = [TEST 2]. |
| Delete | `DELETE /products/{id}` while still in TEST 2 | **204**, allowed even while in a scheduled show. Then GET → 404 `product-not-found`; a second DELETE → 404. |

**What "inactive" means.** The API has no inactive flag or status. An auction that is in no upcoming or live show reads as `active_in_shows: false` and is "not purchasable anywhere". An ADD brings it straight back into a lineup; there is no separate reactivate call. So the Phase 3 end-of-show re-add is a plain ADD per product (one call each, about 13 s for 125 items at 10/s).

## Phase 3 additions (verified live 2026-12-04)

Checked with `npm run whatnot:categories`: one throwaway product per category, published as an auction with **no show**, read back, then deleted (all 8 created, published, and deleted; none left behind).

**Categories and attributes.** There is still no taxonomy endpoint. The public file `https://raw.githubusercontent.com/Whatnot-Inc/product-taxonomy/main/data/taxonomy.json` (version 1.2.3) lists every category id and its attribute ids, and they matched what the API accepted. No attribute is required.

| Sub-category (app) | Category id | Condition attr | Other attrs the app sends |
| --- | --- | --- | --- |
| Women's Contemporary | `146` | `73` | brand `80`, size `74`, color `972`, type `75` |
| Women's True Vintage | `659` | `73` | brand `80`, size `74`, color `972`, type `96824` |
| Y2K | `658` | `73` | same as True Vintage |
| Women's Shoes | `1842` | `73` | brand `80`, color `972`, size `39982` (values like `8W`) |
| Jewelry › Contemporary Costume | `398` | `11639` | none (its other attributes are item type, ring/necklace/bracelet size, metal) |
| Bags & Accessories › Other Accessories | `240` | `49268` | none |
| Bags & Accessories › Midrange & Fashion Bags | `267` | `559` | brand `560` |
| Bags & Accessories › Sunglasses & Eyewear | `2149` | `49263` | none |

**Condition words are not the CSV words.** Each attribute is an ENUM (a wrong word is refused).

| Attribute | Accepted values |
| --- | --- |
| `73` (Women's Fashion) | New With Tags, New without Tags, New with Defects, Pre-owned - Excellent, Pre-owned - Good, **Pre-owned - Fair**, **Pre-owned - Damaged** (the CSV says "Fair" and "Damaged") |
| `11639` (Jewelry) | New, New with defects, Pre-owned - Excellent, Pre-owned - Good, Pre-owned - Fair, Pre-owned - Damaged |
| `49268` (Other Accessories), `559` (Bags) | New With Tags, New Without Tags, New With Defects, Excellent, Very Good, Good, Fair, Poor |
| `49263` (Sunglasses) | New With Tags, New Without Tags, New With Defects, **Pre-owned -** Excellent / Very Good / Good / Fair / Poor |

`type` (`75`, Women's Contemporary): Accessories, Activewear, Bags, Bottoms, Dresses, Hats, Intimates & Shapewear, Jewelry, Jumpsuits, Other, Outerwear, Sets, Shoes, Sunglasses, Sweaters, Tops. `96824` (vintage): Dresses, Intimates, Jeans, Jumpsuits, Loungewear, Outerwear, Pants, Sets, Shorts, Skirts, Sleepwear, Swimwear, Sweaters & Knits, Tops. Color `972` is free text with 19 suggested values.

**`hazardous_material` is accepted on `POST /products`** (`"not_hazardous"`), so no follow-up PATCH is needed. The published OpenAPI now lists it on both create and update.

**Publishing needs a photo that Whatnot has already loaded.** `POST /merchandising/products/{id}` with `transaction_type: auction` answers 422 right after create if the photo is still loading:

```json
{"type":"merchandising-rejected","title":"Merchandising rejected","status":422,
 "detail":"This product isn't ready to publish: 1 thing(s) to fix.",
 "errors":[{"field":"media","message":"Add at least one image. Images are processed in the background, so retry shortly if one was just added."}]}
```

The message is in the `errors` list, not in `detail`; the app's error text now includes it. Photos from an ordinary public URL (`https://httpbin.org/image/jpeg`) were loaded **within 2 seconds** and re-hosted on `images.whatnot.com`. An image on `upload.wikimedia.org` was never loaded (30 s and 80 s waits), so Whatnot's fetcher cannot read every host. The app therefore waits for the first photo before publishing and, if none arrives in 10 minutes, fails with a plain message.

**Idempotency keys.** `POST /inventory/set` treats a repeated `idempotency_key` as already applied even for another variant (seen in the fake, assumed for the real API), so the app builds the key from the barcode ID **and** the variant id, and uses a random key for each re-up.

## Still to verify

- [ ] **Unsold items after a show really ends.** Not testable without ending a show. Expected (to confirm at the first real or rehearsal show in Phase 3): the product keeps its listing and quantity 1, `active_in_shows` turns false once the show is `ended` (ended shows are not listed under the product's shows), and ADD to the next show re-lists it. If Whatnot instead zeroes the quantity, re-add must also `POST /inventory/set` quantity 1.
- [ ] **Edits while the product is in a live show** (step 5). Possible results per the docs: 422 `field-not-editable` / `variant_not_editable`. The measurements screen queues and retries on those, as the spec says. Confirm during the Phase 4 rehearsal.
- [ ] **Image ingest from a B2 link** (public or signed). Ordinary public URLs work (2 s). The app's Setup page → "Run Whatnot checks" tests B2 with a throwaway product; Ollie runs it before the first real push.
- [x] `hazardous_material` on `POST /products`: accepted (Phase 3).
- [x] Category ids and condition attributes for jewelry, bags, sunglasses, shoes and vintage: confirmed with a published test product each (Phase 3).
- [ ] Does Whatnot keep serving its own copy of a photo after the B2 original is deleted? It re-hosts on `images.whatnot.com` (verified), but the app only deletes originals after reading the copy back, and only on Ollie's click.
