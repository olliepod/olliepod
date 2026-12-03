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

- [ ] **7. Approved covers on Whatnot.** After Phase 3 pushes five items with approved AI covers: open each in
  Whatnot (Seller Hub, or the app's link). **Expect** the AI cover as the first photo, colours matching the
  original, the other photos after it.

## Later phases

Added here as each phase is built.
