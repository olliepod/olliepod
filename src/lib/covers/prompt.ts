// The text sent with each cover: Ollie's prompt (current version) plus a short note about this item.
// Her prompt asks for a mannequin "appropriate to its actual tagged size", so the size goes along.
// The brand is not sent: her prompt forbids fabricated labels, and a brand name invites one.
import { itemTypeByKey } from "@/lib/listing/catalog";

export interface PromptItem {
  typeKey: string | null;
  sizeDisplay: string | null;
  isNwt: boolean;
}

export function buildCoverPrompt(promptText: string, item: PromptItem): string {
  const lines: string[] = [];
  const type = itemTypeByKey(item.typeKey)?.label;
  if (type) lines.push(`Garment type: ${type}.`);
  if (item.sizeDisplay) lines.push(`Tagged size: ${item.sizeDisplay}.`);
  if (item.isNwt) lines.push("New with tags: keep any hang tags exactly as photographed.");
  lines.push("The first reference photo shows the whole garment; the others show details and labels of the same garment.");
  return `${promptText.trim()}\n\nTHIS ITEM\n${lines.join("\n")}`;
}
