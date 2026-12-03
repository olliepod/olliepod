// Ollie's catalog prompt, word for word (docs/catalog/ollie-catalog-prompt-v1.md). This is only the
// seed: the prompt is an editable setting in the app with a version history (spec Phase 6 section 2).
// covers.test.ts checks this matches the document.
export const DEFAULT_PROMPT_V1 = `OLLIE'S CLOSET — EVERYDAY CATALOG PHOTOGRAPHY
OBJECTIVE
Transform the supplied garment reference images into photorealistic, professional e-commerce catalog photography. Professionally present the original garment without redesigning, restyling, or misrepresenting it. Every image must appear photographed in the same commercial studio.
FORMAT & COMPOSITION

* Square 1:1 aspect ratio, high resolution.
* One centered, straight-on, front-facing garment.
* Maintain a minimum 7% margin on all four sides.
* Maximize garment size within these boundaries while preserving natural proportions.
* Show the entire garment, including sleeves, straps, hems, ties, and fringe.
* Long garments must remain fully visible, with additional negative space on the sides as necessary.
* Never crop, stretch, compress, or distort the garment.

GHOST MANNEQUIN & PLUS-SIZE PROPORTIONS
Display the garment on a completely invisible, anatomically realistic plus-size ghost mannequin appropriate to its actual tagged size and construction.
Maintain natural bust fullness, shoulder width, torso depth, stomach, waist, hips, thighs, and arm proportions. The garment must appear naturally worn, with realistic three-dimensional volume, body curvature, hollow openings, fabric tension, and gravity.
Never artificially slim, cinch, exaggerate curves, or convert plus-size garments into straight-size proportions. Preserve the intended fitted, relaxed, oversized, boxy, structured, or flowing silhouette.
GARMENT ACCURACY
Use the current reference photographs as the sole visual source of truth. Preserve exact colors, undertones, patterns, print scale and placement, graphics, lettering, fabric texture, transparency, construction, length, neckline, sleeves, seams, stitching, buttons, closures, pockets, trims, embellishments, and hemlines.
Preserve original washes, fading, distressing, and actual condition. Never invent, remove, relocate, or modify garment features. Do not transfer details from previous garments or fabricate labels.
GARMENT PREPARATION
Remove accidental wrinkles, storage creases, and compression folds to create a professionally steamed or ironed appearance. Preserve natural draping, intentional pleats, ruching, gathering, fabric texture, and realistic material behavior.
The garment must remain lifelike, not plastic, airbrushed, excessively smooth, or artificially glossy. Do not conceal stains, damage, or actual wear.
BACKGROUND & LIGHTING
Use a consistent, seamless neutral cream background (#F5F0E8). No seasonal color variations, scenery, textures, visible floors, walls, or horizon lines.
Use soft, diffused upper-left studio lighting with gentle frontal fill and a subtle, realistic soft-edged shadow behind and slightly below the garment. Maintain neutral white balance, accurate garment colors, visible fabric details, and sufficient background separation.
RESTRICTIONS
No visible mannequin, human body, skin, hangers, clips, supports, props, accessories, unrelated clothing, added text, watermarks, borders, or decorative elements.
Do not tuck, roll, cuff, knot, belt, or restyle garments unless part of their original design. Preserve open-front construction and original closures. Display only the actual product.
QUALITY CONTROL
Before finalizing, verify garment accuracy, realistic plus-size shaping, complete garment visibility, consistent margins, square format, cream background, natural fabric texture, soft shadows, and polished retail catalog quality.
For revisions, change only the requested element and preserve all other approved characteristics.
Prioritize accurate product representation over aesthetic enhancement.`;
