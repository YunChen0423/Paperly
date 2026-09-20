export const AI_NOTE_LIMIT = 200;
import { isRichText, richTextPlainText } from "@/lib/rich-text";

export function limitAiNote(value: string | string[]): string | string[] {
  if (typeof value === "string") {
    if (isRichText(value)) {
      if (Array.from(richTextPlainText(value)).length > AI_NOTE_LIMIT) throw new Error("核心内容每项最多 200 字");
      return value;
    }
    const chars = Array.from(value.trim());
    return chars.length <= AI_NOTE_LIMIT ? value.trim() : `${chars.slice(0, AI_NOTE_LIMIT - 1).join("")}…`;
  }
  let remaining = AI_NOTE_LIMIT;
  const items: string[] = [];
  for (const item of value) {
    if (remaining <= 0) break;
    const chars = Array.from(item.trim());
    const shortened = chars.length > remaining ? `${chars.slice(0, Math.max(0, remaining - 1)).join("")}…` : item.trim();
    if (shortened) items.push(shortened);
    remaining -= Array.from(shortened).length;
  }
  return items;
}
