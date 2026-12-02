# OlliePod Whatnot Listing System — Build Spec

Dec 1, 2026 · @ollie

This is the single source of truth for adding a Whatnot listing system to OlliePod: batch photo intake, AI listing text, item numbering, barcode labels, push to Whatnot through its Seller API, and scan-to-pin during live shows. Read all of it before writing code, build phase by phase, and treat anything written here as already decided.

## Revised build order (changed 2026-12-02)

Phase 0 and Phase 1 are done, and Ollie's 10-item test passed. The order below replaces the order of the phase headings. Phase numbers stay the same so existing references still work.

1. **Phase 2, labels.** Build everything now: layout, PDF, HOLD pages, reprints, calibration page, separator card, scan test box. Test what can be tested without hardware (decoder round trip from generated images, page size and page count in the PDF).
2. **Phase 6, AI catalog cover images.** Moved up because Ollie needs the covers to list items. Start the bake-off as soon as she supplies her inputs (speed target, five sample items, two or three example catalog photos). Items can be pushed in Phase 3 only after their cover is approved.
3. **Phase 3, push to Whatnot, shows, evergreen items.** Uses the approved AI cover as the listing image.
4. **Phase 4, live mode and the pin extension.** Build everything. Typing fallback and simulated scans can be tested without the scanner.
5. **Phase 5, sales sync.**
6. **Hardware and live test pass.** When Ollie has the printer and scanner, run every deferred "Ollie's turn" checklist from Phases 2 and 4, then fix what turns up.

**Rule change.** Waiting on Ollie's hardware tests no longer blocks the next phase. When a phase is finished except for tests that need her printer, scanner or Whatnot screen, Claude Code marks it "built, hardware test pending" in `CLAUDE.md`, lists each pending test with exact clicks in `docs/PENDING_TESTS.md`, and moves on. Steps that need an action in her Whatnot account (dividers, test shows, rehearsal) still block only the steps that depend on them.

## How to use this spec

**Files to keep in the repo**

- `docs/SPEC.md`: a copy of this document. Re-read it at the start of every phase and after any context compaction.
- `docs/DECISIONS.md`: log every decision made that this spec does not cover (date, decision, reason).
- `docs/WHATNOT_API_NOTES.md`: verified API facts from Phase 0, with real request and response examples.
- `CLAUDE.md`: points to the three files above and shows which phase is current.

**Autonomy rules**

1. Decide and proceed on anything routine: libraries, folder structure, screen layout, migrations, tests, deploys, error handling. Do not ask permission for routine steps.
2. Run typecheck, lint and tests before every commit. Commit small and often. Deploy a Vercel preview and check it yourself wherever you can.
3. Ask Ollie only for three things: credentials, accounts or settings only she can create; physical tests (printer, scanner, her Whatnot screen, her phone); and product decisions this spec does not cover. Put all questions in one message and give a recommended default for each.
4. End every phase with an "Ollie's turn" checklist: exact clicks, expected result. Do not start the next phase until she reports a pass.
5. Never print or commit a secret. Keys live in Vercel environment variables. The app sits behind a single-user login.
6. Before any destructive step, take a database snapshot if the host offers one, and note it in DECISIONS.md.
7. Do not redesign existing OlliePod screens. Add a new Whatnot section beside them. The existing weekly Whatnot CSV import stays until Phase 5 replaces it.
8. Keep all Whatnot-page automation (the Chrome extension) in its own folder so a Whatnot redesign cannot break the app.
9. Use plain language in the UI. Intake and measurements screens must work well on an iPhone; review, show builder and live mode are used on a laptop with Chrome.

**Model and effort in Claude Code.** Sonnet 5.5 at high for routine phases. Opus 5.5 at xhigh for Phase 0, the numbering logic and the Chrome extension. Max only when stuck. Switch with `/model` and `/effort`.

## One-time setup

Ollie does the account and settings steps below (about half an hour, my estimate). Claude Code does everything else. Claude Code gives her exact clicks for any step that is hers.

| # | Step | Who | Details |
| --- | --- | --- | --- |
| 1 | GitHub access | Ollie | Install the Claude GitHub App on the OlliePod repo with write access. Project threads need the app; a token from /web-setup alone is not enough. |
| 2 | Cloud environment named "OlliePod" | Ollie | Network access wide enough to reach api.whatnot.com, api.anthropic.com, the Backblaze B2 endpoint, Vercel and Neon. The Default environment has limited access. Claude Code tests each host in Phase 0 and reports any that are blocked. |
| 3 | Vercel environment variables | Ollie | Claude Code supplies exact names: `WHATNOT_API_TOKEN`, `ANTHROPIC_API_KEY`, `IMAGE_API_KEY` (Phase 6), `WHATNOT_WEBHOOK_SECRET` (Phase 5), `APP_PASSWORD` if the app has no login, plus the existing database and B2 keys. Claude Code checks that the app reads them. |
| 4 | Anthropic Console | Ollie | Create an account, buy prepaid credits, create a key named "olliepod-prod", turn on a low-balance alert if offered. A Claude Pro plan does not include API use. |
| 5 | Whatnot API token | Ollie | Developer dashboard, Personal access tokens, Generate new token. Name "OlliePod app", no expiration. Write access for products, inventory and merchandising; read access for orders, shows, shipping, analytics and reports if offered. Copy it once and paste it only into Vercel. Never paste it into chat. |
| 6 | Shop dividers | Ollie | Create the ten divider listings (000, 100, 200 through 900) and the random-pull listing 000A (quantity 1000) in Whatnot by hand. Needed before Phase 3. |
| 7 | Hardware | Ollie | A 2D barcode scanner that types like a USB keyboard, and 2x1 inch thermal labels for her existing printer. |
| 8 | Database snapshot | Claude Code | Before the Phase 1 wipe. |
| 9 | Webhook registration | Ollie | Phase 5. Claude Code supplies the URL and topic list; the signing secret goes into Vercel. |

## Decided: item numbers

Every item gets a buyer-facing number that reflects its series, and a separate permanent barcode ID. Numbers are reused when items sell; barcode IDs never are.

| Series | Name | Usable numbers |
| --- | --- | --- |
| 000 | Ollie's Picks | 001 to 099 |
| 100 | New With Tags | 101 to 199 |
| 200 | Vintage (True Vintage or Y2K) | 201 to 299 |
| 300 | Outerwear & Layers | 301 to 399 |
| 400 | Tops & Knitwear | 401 to 499 |
| 500 | Dresses, Rompers & Jumpsuits | 501 to 599 |
| 600 | Jeans & Bottoms | 601 to 699 |
| 700 | Bras, Intimates & Swimwear | 701 to 799 |
| 800 | Shoes | 801 to 899 |
| 900 | Accessories & Jewelry | 901 to 999 |

**Rules**

1. The x00 numbers (000, 100, through 900) are shop dividers that Ollie creates by hand in Whatnot. They are never assigned to items. The random-pull listing 000A is also reserved. These are "evergreen" items: linked in the app, never numbered, no cost.
2. Ollie picks the series and the item type for every item at review. No automatic category guess decides a number. Items in Ollie's Picks also have a type and are priced by that type.
3. Numbers are assigned when a batch is finalized, in stack order (the order of the photos). Each item gets the smallest unused plain number in its series.
4. If all 99 plain numbers in a series are in use, new items get a letter suffix on the same numbers: 501A, 502A and so on, smallest first, then B, then C. Whenever a plain number frees up, it is used first. Suffixed numbers sort next to their plain twin (501, 501A, 502). Ollie accepts this.
5. A number belongs only to an item that has not sold. It frees the moment an order for that item arrives, or the item is deleted. Existing items are never renumbered; only new items fill gaps.
6. A returned or cancelled item keeps its number if that number is free; otherwise it gets the smallest free number in its series after Ollie confirms.

**Required unit test.** Dresses 501 to 509 were numbered. Everything has sold except 502 and 507. The next eight new dresses must be numbered 501, 503, 504, 505, 506, 508, 509, 510, in that order.

**Barcode ID.** `OP` followed by a six-digit sequence (OP000001), unique forever and never reused. It is printed as a Code 128 barcode. It is stored in Whatnot as the product `external_id` and the variant `sku`, so every sale returns it.

## Decided: titles, sizes, descriptions, measurements

Titles, sizes and descriptions are built by deterministic code from fields, never written freehand by the AI. The AI only extracts fields; code enforces the format. Cover the title builder, size mapper and numbering with unit tests.

**Title format**

`NUMBER | NWT | BRAND | SIZE PTP n" | Description`

- The number is first: three digits plus an optional letter, no "#".
- The NWT section appears only for New With Tags items. The brand section is dropped when there is no brand. PTP appears only once a measurement exists.
- The description part is a short phrase: color and item, such as "Black Maxi Dress".
- The brand is written in uppercase (assumption, see the last section).
- Whatnot's title length limit is found in Phase 0. If a title is too long, shorten only the description phrase. Never cut the number, NWT, brand, size or PTP.

Examples:

- `503 | NWT | TORRID | 2 (2X) PTP 24" | Black Maxi Dress`
- `412 | LANE BRYANT | 18/20 (2X) | Floral Tank Top`
- `601 | LEVI'S | 18 | Straight Leg Jeans` (jeans get no X code)

**Size rules.** Size appears in both the title and the description, always.

| Tag size | Printed as |
| --- | --- |
| Torrid 00 | 00 (M/L) |
| Torrid 0 | 0 (XL) |
| Torrid 1, 2, 3, 4, 5, 6 | 1 (1X), 2 (2X), 3 (3X), 4 (4X), 5 (5X), 6 (6X) |
| Other brands 14 or 16 | 1X added: 14/16 (1X) or 16 (1X) |
| 18 or 20 | (2X) added |
| 22 or 24 | (3X) added |
| 26 or 28 | (4X) added |
| 30 | (5X) added |
| 32 | (6X) added |
| Letter sizes (XL, 2X) | As printed on the tag |
| Below 14, or anything not in this table | As printed on the tag; the review screen highlights it |

**Jeans exception.** Jeans, including Torrid jeans, never get an X code; print the tag size only. Pants, skirts and other bottoms do get X codes.

**Description format.** Plain and short, with no keyword line. Lines with no data are omitted:

```
Condition: New with tags            (NWT items only)
Size: 2 (2X)
Material: 95% polyester, 5% spandex
Measurements (inches): PTP 24, Waist 20, Hips 26, Length 30
Flaws: stain on left sleeve
```

The Flaws line is required. Ollie types the flaws or taps "No flaws" (prints "No flaws noted"). An item cannot be approved until one is chosen. The AI never fills in flaws.

**Measurements by type**

| Type | Fields |
| --- | --- |
| Tops, sweaters, jackets and coats, cardigans, blazers, kimonos, vests | PTP, waist, hips, length |
| Dresses, rompers and jumpsuits | PTP, waist, hips, length |
| Jeans, pants and other bottoms | PTP, waist, hips, length |
| Skirts | Waist, length |
| Jewelry | Length, or ring size |
| Shoes | None |
| Bras, swim, accessories | All four, optional |

**Measurements screen.** Measurements are added after intake, in batches, by voice or typing. One text box. On iPhone the keyboard's built-in dictation mic works inside any text box, so build no speech recognition. Ollie dictates or types lines such as "503 PTP 24 length 30. 412 PTP 22 waist 20 length 26."

1. The Claude API parses the text into item number plus fields, using structured output. Spoken numbers ("five oh three") become 503. Anything unparseable is flagged, never guessed.
2. Numbers are matched only among items that have not sold. An unknown number is flagged.
3. A preview table shows item number, current title, parsed fields and new title. Ollie confirms.
4. On confirm, the description and title (PTP after the size) update in the app and in Whatnot through the product update call.
5. If Whatnot refuses an edit because the product is in a live show, queue it, retry after the show, and show the status.
6. Scanning a barcode into the box inserts that item's number.

## Decided: pricing, Whatnot mapping, shipping, cost

**Suggested starting bid by item type.** Ollie can override any price at review or later. Prices are whole dollars.

| Item type | Series | Starting bid |
| --- | --- | --- |
| Tops | 400 | $8 |
| Sweaters (including cardigans) | 400 or 300 | $10 |
| Jackets and coats (including blazers) | 300 | $15 |
| Kimonos | 300 | $10 |
| Vests | 300 | $10 |
| Dresses | 500 | $12 |
| Rompers and jumpsuits | 500 | $12 |
| Jeans | 600 | $10 |
| Pants and other bottoms | 600 | $10 |
| Skirts | 600 | $8 |
| Bras and lingerie | 700 | $10 |
| Swim | 700 | $8 |
| Shoes | 800 | $10 |
| Accessories | 900 | $8 |
| Jewelry | 900 | $12 |

NWT (100s) and Vintage or Y2K (200s) items get no suggestion. Ollie types a price before she can approve them. Ollie's Picks follow their item type. Clearance: Ollie selects items in the show builder and sets them to $2; they stay at $2 afterward (no automatic restore).

**Whatnot category mapping.** Use the strings in Whatnot's CSV template as the reference and confirm them through the API in Phase 0.

| Item | Category | Sub-category |
| --- | --- | --- |
| Series 000, 100, 300 to 700 | Women's Fashion | Women's Contemporary (editable) |
| Series 200 | Women's Fashion | Women's True Vintage or Y2K (Ollie picks at review, required) |
| Series 800 | Women's Fashion | Women's Shoes |
| Series 900, jewelry | Jewelry | Contemporary Costume |
| Series 900, accessories | Bags & Accessories | Other Accessories (Ollie can choose Midrange & Fashion Bags or Sunglasses & Eyewear) |

When Ollie picks series 900, the app asks "jewelry or accessory?" because the two categories use different condition words.

**Condition values**

| Category | Default | NWT item | Other allowed values |
| --- | --- | --- | --- |
| Women's Fashion | Pre-owned - Good | New With Tags | New without Tags, New with Defects, Pre-owned - Excellent, Fair, Damaged |
| Jewelry | Pre-owned - Good | New | New with defects, Pre-owned - Excellent, Fair, Damaged |
| Bags & Accessories | Good | New With Tags | New Without Tags, New With Defects, Excellent, Very Good, Fair, Poor |

Ollie does not use "New without Tags" for now. A quick tap changes any item's condition.

**Listing settings for every item**

- Auction only. Quantity 1. No offers. Auctions are always reserved for live and sold only in shows.
- Shipping uses Ollie's own shipping profile named REDUCED, not a preset weight. Look it up by name from the shipping dimension profiles list, cache its id, and fail loudly if it is missing. Every item uses it.
- Hazmat: not hazmat.
- One image: the original cover photo until Phase 6, then the AI catalog image.
- Product `external_id` and variant `sku` hold the barcode ID.

**Cost per item.** One global setting, default $4.50, editable. Each item copies the value at creation, so changing the setting later does not alter old items. Random-pull sales (000A) use the setting at the time of sale. If the Whatnot API accepts a cost field, send it; otherwise keep cost in the app only.

## Data model and item status

The tables below are a starting point. Adapt names to the existing OlliePod schema, but keep every field and constraint listed.

**Tables**

- `settings`: cost per item, next barcode sequence, cached REDUCED profile id.
- `series` and `item_types`: seeded from this spec (series ranges, type names, suggested prices, measurement fields, Whatnot category and sub-category defaults).
- `batches`: id, created time, status (open, finalized, pushed).
- `items`: barcode ID (unique), batch, stack position, series, type, number value and suffix, display number, status, brand, raw and display size, material, color, description phrase, flaws, no-flaws flag, condition, sub-category, NWT flag, price, cost, measurements (PTP, waist, hips, length, ring size), title, description, Whatnot product and variant ids, run count, sold time and price.
- `photos`: item, B2 key, kind (cover, size tag, material tag, detail, separator), capture time, position, hidden flag, deleted time.
- `evergreen_items`: label, Whatnot product id, kind (divider or random pull).
- `shows` and `show_items`: Whatnot show id, title, status, start time, which items are in which show.
- `scans`: item, show, time, result.
- `sales`: Whatnot order and order item ids, matched item or evergreen id, price, fees, cost snapshot, sold time, matched flag.
- `webhook_events`: webhook id (unique), type, received and processed times.

**Constraint.** A partial unique index on series, number value and number suffix for items whose status is not sold or deleted. This makes duplicate live numbers impossible.

**Status flow.** draft, then approved, then finalized (number and barcode assigned, label printable), then pushed (Whatnot product exists), then listed (in a show lineup), then sold. Side paths: unsold after a show ends, which returns to listed when re-added to a show; and returned, which restocks.

## Phase 0: connection test

Goal: prove every Whatnot API call this spec depends on works, before any feature is built on top of it. API base URL: `https://api.whatnot.com/seller-api/rest/v2`, with an `Authorization: Bearer` token. The limit is 10 requests per second per seller per app.

**Build**

1. Check the environment can reach api.whatnot.com, api.anthropic.com and the B2 endpoint. If the cloud session blocks a host, run the probes through a protected admin route on the deployed Vercel app instead, and say so.
2. With `WHATNOT_API_TOKEN`: call `GET /users/me`, then `GET /shipping/dimension_profiles` and find the profile named REDUCED. Find how to read categories, attributes and condition values through the API; if no endpoint exists, learn them from error messages and the CSV template values in this spec.
3. Create one test product through `POST /products`: spec-format title, description, Women's Fashion and Women's Contemporary, a condition, one image URL from a public B2 object, the REDUCED profile, `external_id` TEST-0001, and a variant with `sku`, quantity 1. Work out the exact request body. Two known unknowns: how media is passed, and where the auction start price goes (the docs name `pricing.auction.start_price` in one place and a variant `price` field in another).
4. Set it to an auction reserved for live with `POST /merchandising/products/{product_id}`, adding it to Ollie's scheduled test show (shows strategy ADD). Read it back with the GET calls and confirm every field.
5. Change its title and description with `PATCH /products/{product_id}` while the show is only scheduled. Record whether a product inside a live show would refuse edits.
6. Test re-listing: REMOVE it from the show, ADD it to a second show, and record what "inactive" means for an unsold product and whether adding it to a show reactivates it.
7. Delete the test product.

**Find and record:** the title length limit; image requirements; whether Whatnot keeps its own copy of an image after import (decides when originals may be deleted in Phase 6); whether a cost field exists; the rate-limit headers.

**Deliver.** Write `docs/WHATNOT_API_NOTES.md` with real request and response examples. Log any change to this spec in `DECISIONS.md`. If something blocks the plan, for example the REDUCED profile cannot be attached through the API, stop and report the options.

**Ollie's turn**

- [ ] Create the API token (setup step 5) and paste it into Vercel only.
- [ ] Create one scheduled test show and one more scheduled show for the re-list test.
- [ ] Tell Claude Code when both exist. Afterward, check Seller Hub for the test product with REDUCED shipping, and delete it if it is still there.

## Phase 1: wipe, batch intake, review, AI listing text

Goal: Ollie photographs a stack of items, uploads the photos, reviews and approves drafts, and finalizes the batch to get numbers.

**1. Wipe.** Take a database snapshot first and log it. Then clear all OlliePod inventory-management data for a clean slate. Do not touch the household budgeting app, which is a separate app. Keep the existing screens in place, empty; Ollie will review them screen by screen later. Seed the series and item types from this spec.

**2. Batch intake (iPhone).**

- A "New batch" screen where Ollie multi-selects photos. A full batch may be 100 items and hundreds of photos, so uploads work in chunks and every chunk joins the same open batch.
- In the browser, read each photo's capture time, convert HEIC to JPEG, resize the longest side to about 2048 px, then upload to B2 with progress, retry and resume.
- Sort by capture time, then file modified time, then filename. Ollie can drag photos to reorder.
- Separator card: a printable page (from the app) with a large QR code reading `OLLIEPOD:NEXT` and the words NEXT ITEM. Ollie photographs it between items. Detect it in the browser or on the server.

**3. Grouping.** An item is the run of photos between separator cards. Photos before the first card form item 1. Repeated cards and empty groups are ignored. Show the proposed groups; Ollie can move a photo, split or merge items, delete a photo or item, and drag items to reorder before finalizing.

**4. AI reading.** One Claude API vision call per item (default model `claude-haiku-5-5`, configurable). Return structured JSON: item type guess, color, brand, size exactly as on the tag, material text, which photos are the size tag and the material tag, a cover photo, a short description phrase, and confidence per field. Never guess: anything unreadable is null. Store the raw JSON. Run items in parallel with a concurrency limit and show progress. Target: 100 items in about 10 minutes; tune it.

**5. Review screen (laptop and phone).** One card per item:

- Photo strip, with the AI-read size and material highlighted beside the tag photo so a misread is obvious at a glance.
- Tap the series, then the item type (the AI suggests, Ollie confirms). An NWT toggle defaults on for series 100. For series 200, a required True Vintage or Y2K toggle. For series 900, jewelry or accessory.
- Fields for brand, size, material, color and description phrase, plus flaws (typed, or the "No flaws" button), price (suggested by type, blank for 100s and 200s) and condition.
- A missing tag is flagged. Size must have a value, typed by hand if no tag exists. No tag means no AI value; the app never invents one.
- Live preview of the title and description, with a character count against the Whatnot limit.
- Approve, with a bulk "approve all complete". Un-approve any time before finalizing. Replace or delete a photo, including retaking it.

**6. Finalize.** Assigns numbers in stack order to approved items only, and barcode IDs to all approved items. Show the list in stack order: position, number, barcode ID, title. Unapproved items show HOLD at their position. "Un-finalize" is allowed until any item in the batch has been pushed; it releases numbers and voids labels.

**7. Measurements screen.** As specified under titles and descriptions above.

**Acceptance**

- The numbering unit test passes. Title, size and description builders are covered by tests, including every size rule and the jeans exception.
- A 100-item test batch groups correctly, finalizes and shows no duplicate numbers.

**Ollie's turn**

- [ ] Photograph 10 items with a separator card between each. Upload from her iPhone in two chunks.
- [ ] Check the grouping, review and approve nine of them, leave one unapproved, finalize.
- [ ] Check the numbers and the printed-style list in stack order, with HOLD at the unapproved item.
- [ ] Dictate measurements for four items and confirm the titles update.

## Phase 2: barcode labels

Goal: Ollie prints one label per finalized item, in stack order, on her 4x6 USB thermal printer using 2 in x 1 in labels.

**1. Label layout (2 in wide x 1 in tall).**

- Code 128 barcode of the barcode ID (`OP` + 6 digits), generated in the browser as SVG so it prints sharp.
- The item number printed large underneath (for example `412`), readable at a glance while packing.
- Nothing else on the label. Keep quiet zones on both sides of the barcode so the scanner reads it reliably.

**2. Print job.** One multi-page PDF per batch, one label per page, page size exactly 2 in x 1 in, in stack order. Unapproved items print a HOLD page (large word HOLD plus the stack position) so the physical stack and the labels stay aligned. Add a "Reprint one" button (by number or barcode ID) and a "Reprint all" button. A voided label (after un-finalize) is never reprinted.

**3. Calibration page.** A test page with five sample labels and a ruler line, so Ollie can confirm size, offset and scan quality before printing a real batch. Include exact Chrome print settings on the page: paper size 2 x 1 in (custom), margins none, scale 100%, background graphics on.

**4. Separator card PDF.** A printable page with the `OLLIEPOD:NEXT` QR code (from Phase 1), large enough for the iPhone to detect from a stack.

**5. Scan test box.** A text box on the Labels screen. Focus it, scan a label with the keyboard-mode scanner, and show what was read, the matching item and a pass or fail. Handle a trailing Enter from the scanner.

**Acceptance**

- The barcode ID encodes and decodes correctly (unit test round trip).
- The PDF page count equals the number of items in the batch, HOLD pages included, in stack order.
- The calibration page prints at the correct size on Ollie's printer.

**Ollie's turn**

- [ ] Print the calibration page on the 4x6 printer with the 2 x 1 in labels. Tell Claude Code if it is cut off, shifted or blurry.
- [ ] Print the labels for the Phase 1 test batch and check the order against the stack.
- [ ] Scan three labels in the scan test box (once the scanner arrives; until then Claude Code tests the decoder with images).
- [ ] Print the separator card and confirm the iPhone detects it.

## Phase 3: push to Whatnot, shows, evergreen items

Goal: finalized items become Whatnot listings, placed into a show, with no manual re-entry.

**1. Push.**

- Create products via the Seller API using the field mapping decided above (title, description, category, condition, REDUCED shipping profile, cost per item, price, auction, quantity 1, reserved for live). Set `external_id` to the barcode ID and `sku` to the item number.
- Throttle to 10 requests per second per seller. Back off on 429 and 5xx. Idempotent: pushing again must update, never create a duplicate, matching on `external_id`.
- Upload the cover photo and the rest of the photos per the media format verified in Phase 0.
- Per-item status (queued, pushed, failed) with the error shown and a retry button. After a push, mark the item `listed` and store the Whatnot product id.

**2. Show builder.** Pick a Whatnot show (from `GET /shows`), filter items by series, type, size or age, select, and add them to the show with `POST /merchandising/products/{id}` and the `shows` object (strategy ADD, up to 25 show ids). Show the count already in the show and warn on duplicates.

**3. Evergreen items.** The x00 dividers and 000A (random pull, quantity 1000) are created by Ollie in Whatnot. The app links them once by id. It never numbers them. A "Re-up to 1000" button resets 000A's inventory with `POST /inventory/set`. $2 clearance items keep their $2 price. Adding the dividers and 000A to a show is a single button.

**4. End-of-show re-add.** After a show ends, list unsold items. One button re-adds them to the next show through the API. About 13 seconds for 125 items at the rate limit; show progress. Phase 0 must confirm that unsold items can be re-added this way. If not, document the actual behavior and build the closest alternative.

**5. Price edits.** Edit price in the app and push the change with `PATCH /products`. Bulk price change by series or type.

**6. Safety.** Nightly database backup to B2 with a 14-day retention. An aging list (listed more than N days, N a setting) to help Ollie decide what to discount.

**Acceptance**

- 10 test items push with no duplicates on a second run.
- A test show gets those items added, and the 000A re-up works.
- A failed push shows an error and retries cleanly.

**Ollie's turn**

- [ ] Create the shop dividers and 000A in Whatnot and give Claude Code their names.
- [ ] Check the 10 pushed items in Whatnot: title, photos, price, shipping profile, condition, category.
- [ ] Build a small test show and confirm the lineup.
- [ ] After a real or rehearsal show, run the end-of-show re-add and confirm the unsold items are in the next show.

## Phase 4: live mode and the pin extension

Goal: during a show, scanning a label pins that item in Whatnot.

The Seller API has no pin action. Pinning is done by a Chrome extension that presses Pin on Whatnot's seller page. Whatnot's terms of service for UI automation are unverified; record that in `docs/DECISIONS.md` and tell Ollie plainly in the Phase 4 hand-off.

**1. Live mode screen (laptop, Chrome).**

- One large, always-focused scan input. The scanner types the barcode ID and Enter.
- On scan: look up the item, show its number, title, size and price in large type, and send a pin request to the extension. A scan counts as a run for that item.
- Scanning an item that is not in the current show offers "Add to show and pin" (uses the Phase 3 API call).
- A typing fallback: type the item number and press Enter to do the same thing.
- Show the last five scans with status (pinned, not found, not in show, error). Scanning only pins; it never starts the auction.

**2. Chrome extension (Manifest V3, in its own folder ****`extension/`****).**

- Talks to the OlliePod live page through an allowed-origin message channel. Accepts only messages from the OlliePod origin.
- On a pin request it finds the item on Whatnot's seller page by matching the title prefix (the item number) and presses Pin.
- All page selectors live in one config file (`extension/selectors.json`) so a Whatnot layout change is a one-file fix.
- A self-test button checks every selector against the current page and reports which one failed.
- Install by "Load unpacked" in Chrome developer mode. Claude Code writes step-by-step install instructions in `docs/EXTENSION_INSTALL.md`.

**3. Testing.** Use Whatnot's Rehearsal Mode only, never a live show, until Ollie signs off. Claude Code cannot test this against Whatnot from the cloud; Ollie runs the rehearsal and reports results, and Claude Code adjusts selectors from her screenshots.

**Acceptance**

- The scan, lookup and on-screen display work with simulated scans.
- The extension self-test passes on Ollie's rehearsal page.
- Five scans in rehearsal pin the five correct items.

**Ollie's turn**

- [ ] Install the extension (about 2 minutes, with the guide).
- [ ] Start a Rehearsal Mode show, load 10 items, scan five labels and confirm each pin.
- [ ] Try the typing fallback and one scan of an item not in the show.
- [ ] Tell Claude Code how long a scan-to-pin takes and whether it ever pinned the wrong item.

## Phase 5: sales sync

Goal: when an item sells on Whatnot, the app knows, frees the number and records the sale.

**1. Webhook endpoint.** A route on the Vercel app. Verify the signature: HMAC-SHA256 over `{webhook-id}.{webhook-timestamp}.{raw body}`, using the signing secret with the `wn_wh_` prefix stripped. Reject timestamps more than 5 minutes old. Respond within 5 seconds (store the event, process after). Deduplicate by webhook-id. Events can arrive out of order and Whatnot retries up to 11 times, so processing must be idempotent. The webhook itself is created by Ollie in the Whatnot developer dashboard (topics: orders.created, orders.updated, shows.started, shows.ended, products.updated, and the show add and remove topics).

**2. Matching.** On `orders.created`, match each order item to an app item by `product_external_id` (the barcode ID). Mark the item `sold`, store sale price, fees if present, order id and date. Free its number immediately for reuse. The barcode ID stays unique forever and is never reused.

**3. Unmatched sales inbox.** Anything that does not match (a divider, 000A, an item made by hand in Whatnot) goes to an inbox screen where Ollie can link it to an item or dismiss it.

**4. Returns and cancels.** On a cancel or return, do not restock automatically. Show a confirmation: "Restock this item?" If yes, keep its number if free; otherwise offer the next lowest free number, with a prompt, and say the label needs reprinting.

**5. Reconciliation.** An hourly job pulls recent orders with `GET /orders` and fixes anything a missed or out-of-order webhook left behind. Run on `shows.ended` too.

**6. Reports.** Per show and per period: items sold, revenue, cost (the $4.50 per item), fees, net and sell-through. Use `/reports` for fees if it matches; otherwise compute from orders. Show the math so Ollie can check it by hand.

**Acceptance**

- A signed test payload is accepted; a bad signature, an old timestamp and a replayed id are all rejected or ignored.
- A simulated sale marks the item sold and frees the number; a second delivery changes nothing.
- The report totals match a hand-calculated example.

**Ollie's turn**

- [ ] Create the webhook in the Whatnot developer dashboard and put the signing secret in Vercel (never in chat).
- [ ] After the next show, compare the app's sold list and revenue against Whatnot's own order list.
- [ ] Review the unmatched-sales inbox and confirm it is empty or sensible.

## Phase 6: AI catalog cover images

Goal: each listing's cover is a clean, catalog-style image generated from the item photos. Only this image is buyer-visible, and only as the cover. This phase was moved up on 2026-12-02 and now comes right after Phase 2, before pushing to Whatnot, because Ollie needs the covers to list.

**1. Bake-off first.** Test at least three image tools on the same five sample items. Score each on color accuracy, fidelity of detail (prints, hardware, stitching, logos must not be invented or changed), cost per image, and speed. Show results side by side for Ollie to choose. She provides a speed target, five sample items and two or three example catalog photos she likes. Record the choice and why in `docs/DECISIONS.md`.

**2. Preset prompt.** Ollie's own catalog prompt is an editable setting in the app, not code. Keep a version history of the prompt.

**3. Review.** A side-by-side screen (original photo vs generated). Approve, regenerate or keep the original. A cover image never goes live without her approval. Reject any image that changes color, pattern, hardware or fit.

**4. Push.** The approved image becomes the cover on Whatnot; the other photos stay as they are.

**5. Originals.** Delete original photos from B2 only after the item is posted and the app has verified Whatnot holds its own copy. Keep the generated image until sold + 30 days. Never delete anything unless both checks pass.

**Acceptance**

- Five items go through generate, review and push with correct colors.
- Deletion is blocked when verification fails (tested).

**Ollie's turn**

- [ ] Provide the speed target, five sample items and example catalog photos.
- [ ] Pick a tool from the bake-off.
- [ ] Approve five generated covers and check them in Whatnot.

## Assumptions to confirm, parked items, sources

**Assumptions Claude Code must treat as provisional.** Ollie has not confirmed these. Build them as settings or easy-to-change rules, and ask once at the first related review:

- The brand is uppercase in the title.
- The flaws line is required; "No flaws" must be tapped explicitly.
- A restock after a return keeps the number if free, otherwise the next lowest, with a prompt.
- 000A and the x00 dividers are never numbered.
- Measurement fields for bras, swim and accessories are all optional.
- Torrid sizes 1, 3, 4, 5 and 6 follow the same pattern as 00, 0 and 2.
- The NWT toggle is tied to series 100.
- The barcode ID format is `OP` + 6 digits.
- Women's Contemporary is the default sub-category for series 000, 100 and 300 to 700.
- Photos before the first separator card form item 1.
- AI images are kept until sold + 30 days.

**Parked (do not build until Ollie asks).**

- The AI image tool decision (Phase 6 bake-off).
- A screen-by-screen review of the existing OlliePod screens.
- Removing the old weekly CSV import (stays until after Phase 5).
- CSV export to Whatnot (not planned; the API replaces it).

**Unverified, to resolve in Phase 0.** The exact create-product request body, the media upload format, the start-price field, the meaning of "inactive", the title length limit, whether unsold items can be re-added to a show through the API, whether the cloud session can reach Whatnot hosts, and Whatnot's terms on UI automation.

**Sources**

- [Whatnot developer introduction](https://developers.whatnot.com/getting-started/introduction/index.md)
- Whatnot developer pages for authentication, rate limits, webhooks and MCP, and the published `openapi.json`
- Ollie's Whatnot CSV template (categories, sub-categories, conditions, shipping values)
