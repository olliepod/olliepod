# Pending tests (Ollie)

Tests that need Ollie's printer, scanner, phone or Whatnot screen. They no longer block the next phase
(spec "Revised build order", rule change of 2026-12-02); they all run in the final hardware and live test pass.
Each test says where to click and what should happen. Tick a box when it passes; tell Claude Code about
anything that does not, with a photo of the label if it looks wrong.

## Phase 2: barcode labels (built 2026-12-02)

**Already verified without hardware:** every label is a PDF page of exactly 2 x 1 in; pages come out in stack
order with HOLD in place; the real PDF, rasterized at 203 and 300 dpi (what a label printer does), scans back to the
right barcode ID with an independent decoder; the calibration labels scan as TEST1 to TEST5; the scan box handles a
scanner's Enter or Tab; the separator card's QR code is read by the app's detector even at 40 dpi.
**What only your hardware can show:** that your printer prints at the right size and position, sharp enough for
your scanner, and that your phone spots the printed card in a photo.

You need: the 4x6 thermal printer loaded with 2 x 1 in labels, Chrome on the laptop, the barcode scanner, plain
Letter paper for the separator card.

- [ ] **1. Calibration labels.** Whatnot Listings → **Labels** → **Print the calibration labels**. In the PDF tab
  press Ctrl+P (Cmd+P on a Mac). Destination: the label printer. **More settings**: Paper size **2 x 1 in**,
  Margins **None**, Scale **100%** (Actual size), **Background graphics** on. Print.
  **Expect** 6 labels. On the first: a thin frame visible on all four sides, and with a real ruler the
  **0 in** to **1 in** marks measure exactly 1 inch. The other five: a sharp barcode with 501, 412A, 001, 999, 250.
  **Tell Claude Code** if anything is cut off, shifted (say which way, roughly how far), blurry, or the inch is off.
  If Chrome has no 2 x 1 in paper size, add it once in the printer's own settings (paper or label size 2 x 1 in),
  then try again.

- [ ] **2. Scan the calibration labels.** Labels → **Scan test** → click the box → scan each of the five sample
  labels. **Expect** five green **PASS** lines: "Calibration label 1" to "5". If a line shows odd letters after
  "read:", the scanner is set to another keyboard layout: set it to US English.

- [ ] **3. Print a real batch.** Labels → **Print a batch** → **Print all** next to your 10-item test batch (or open
  the batch → Numbers list → **Labels** → **Print all**). Same print settings. **Expect** one label per item in stack
  order, **HOLD** with its stack number where an item was not approved. Lay the labels next to the stack: the order
  must match.

- [ ] **4. Scan three real labels.** Labels → Scan test → scan three labels from step 3. **Expect** three green
  PASS lines, each showing the same number that is printed on the label, with its title.

- [ ] **5. Reprint one.** Labels → **Reprint one label** → type one of the numbers (for example 501) → **Reprint one**.
  **Expect** a one-label PDF in a new tab; print it. Then scan it: PASS, same item.

- [ ] **6. Separator card.** Labels → **Separator card PDF** → print on plain Letter paper at 100%. **Expect** a big QR
  code and NEXT ITEM. Photograph two or three items with the card between them, upload them into a new batch.
  **Expect** "separator cards found" to count each card photo, and Group into items to split at the cards.

## Phase 6: AI cover photos (built 2026-12-03)

The bake-off and approving covers are not hardware tests: they are in the Phase 6 hand-off and do not wait for
this list. Only this check needs Whatnot, and it can run once Phase 3 pushes listings:

- [ ] **7. Approved covers on Whatnot.** Same as Phase 3 test 4 below: open each pushed item in Whatnot.
  **Expect** the AI cover as the first photo, colours matching the original, the original photos after it.

## Phase 3: push to Whatnot, shows, evergreen items (built 2026-12-04)

**Already verified without your Whatnot screen:** against a real Postgres and a stand-in for Whatnot: 10+ items push with
no duplicates on a second run; a failed push shows its error and Retry finishes it without a second product; a push
that died halfway finds its product again; photos that Whatnot has not loaded yet wait instead of failing; shows,
duplicates, dividers, 000A re-up, re-add, prices, aging list, nightly backup and the guarded photo deletion all pass.
Against your **real** Whatnot account (throwaway products, all deleted): every category and condition id, the
Reduced shipping profile, `hazardous_material`, the publish rules and photo loading from a public link.
**What only you can show:** that Whatnot loads photos from **your Backblaze links**, how your real items look, and
the show and end-of-show behaviour.

You need: Vercel settings `WHATNOT_API_TOKEN` (already there) and a new `CRON_SECRET` (any long random text, for the
nightly backup), then a redeploy; your 10-item batch finalized, with a cover chosen for each item and a price on each.

- [ ] **1. Whatnot checks.** Whatnot Listings → **Setup check** → **Run Whatnot checks**. **Expect** two green ticks:
  "Shipping profile Reduced found" and "Whatnot can load photos from your storage" (it makes one throwaway listing and
  deletes it; give it up to 30 seconds). If the second line is red, do what it says (usually: make the Backblaze bucket
  public and set `B2_PUBLIC_URL` in Vercel), redeploy, and run it again. **Do this before test 3.**

- [ ] **2. Dividers and 000A.** Make sure the ten dividers (000, 100 … 900) and 000A exist in Whatnot (setup step 6).
  Whatnot Listings → **Dividers and 000A** → **Find my dividers**. For each slot choose its listing from the list (or
  paste its Whatnot product id) and press nothing else: choosing links it. **Expect** all 11 "Linked". Then **Re-up to
  1000** next to 000A. **Expect** "000A is back to 1000 in stock", and 1000 in Seller Hub.
  **Tell Claude Code** if a divider is not found (its title) so the search can be widened.

- [ ] **3. Send 10 items.** Open the batch → **Send to Whatnot** → **Send 10 to Whatnot**. **Expect** every item to turn
  "On Whatnot" in about a minute. An item that fails shows why; press **Retry**. Then press **Send again to update what is
  on Whatnot**. **Expect** no new listings: Seller Hub still has exactly 10 of them.

- [ ] **4. Check them in Whatnot.** Seller Hub → open each of the 10. **Expect** per item: the title as in the app; the
  **AI cover first** with colours matching your garment, then your own photos (the original cover photo comes right
  after it); the price; shipping profile **Reduced**; condition; category; **auction**, quantity 1; not in any show yet.
  **Tell Claude Code** about anything off, with a screenshot.

- [ ] **5. Photo copy check.** On the push screen press **Check Whatnot's copy of 10 items**. **Expect** "Whatnot
  holds its own copy of the photos for 10 items." (If some say "so far", wait a minute and press it again.)
  Optional, only when you are sure: **Delete original photos** on one item (it asks first). Whatnot's copy stays.

- [ ] **6. Build a show.** Whatnot Listings → **Shows** → **Get shows from Whatnot** → open your OlliePod TEST show →
  **Select all** → **Add … to this show**. **Expect** them in the show's lineup in Whatnot. Press add again with the same
  items selected: **Expect** "already in this show", nothing added twice. Then **Add dividers and 000A to this show**.
  **Expect** them in the lineup.

- [ ] **7. Prices.** In the show's list tick two items → **Set selected to $2 clearance**. **Expect** $2 in the app and
  in Whatnot within a minute. Then Whatnot Listings → **Prices**, pick a series, "Add or take off dollars" with -1,
  **Preview**, check the list, then apply. **Expect** the new prices in Whatnot, and the $2 items stay at $2 if you pick
  a series that does not include them (they would go to $1 if included).

- [ ] **8. Measurements after the push.** Measurements screen: dictate "501 PTP 24" for an item that is on Whatnot and
  confirm. On the push screen **Expect** "Send 1 change"; press it. **Expect** the title in Whatnot to gain `PTP 24"`.
  If the item is in a show that is **live**, **Expect** a plain "Whatnot will not allow this edit right now" and the
  change staying marked; it should go through after the show.

- [ ] **9. End of show.** After a rehearsal or real show with your test items in it: Shows → **Refresh shows** → open the
  **next** show → "Re-add what did not sell" → choose the finished show → **Show unsold items** → **Add all**.
  **Expect** the unsold items in the next show's lineup. Items that sold, or that Whatnot shows 0 in stock for, are
  held back and listed (tick only ones you know did not sell to restock them).
  **Tell Claude Code** what Whatnot did to the stock of unsold items after the show (still 1, or 0): this was the last
  open question from Phase 0.

- [ ] **10. Nightly backup.** Add `CRON_SECRET` in Vercel and redeploy. Whatnot Listings → **Backups** → **Back up now**.
  **Expect** "OK: … tables, … rows" and a `backups` folder in your Backblaze bucket holding today's file. The nightly
  job runs by itself at 8:00 UTC (3 am Central); the page shows the time of the last one.

- [ ] **11. Aging list.** Whatnot Listings → **Aging list**. **Expect** an empty list at first (nothing is 30 days old);
  change "Count as old after" to 1 and press Save to see your pushed items appear, then set it back.

## Later phases

Added here as each phase is built.
