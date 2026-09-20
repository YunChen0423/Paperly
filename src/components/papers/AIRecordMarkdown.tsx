import type { ReactNode } from "react";
import { isRichText } from "@/lib/rich-text";
import { RichTextView } from "@/components/ui/RichTextView";

function inlineMarkdown(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|_[^_]+_|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)]+\))/g).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if ((part.startsWith("*") && part.endsWith("*")) || (part.startsWith("_") && part.endsWith("_"))) return <em key={index}>{part.slice(1, -1)}</em>;
    if (part.startsWith("`") && part.endsWith("`")) return <code key={index} className="rounded bg-muted px-1 text-xs">{part.slice(1, -1)}</code>;
    const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
    if (link) return <a key={index} href={link[2]} target="_blank" rel="noreferrer" className="underline underline-offset-2">{link[1]}</a>;
    return part;
  });
}

export function AIRecordMarkdown({ text }: { text: string }) {
  if (isRichText(text)) return <RichTextView value={text} />;
  const lines = text.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  for (let index = 0; index < lines.length;) {
    const line = lines[index].trim();
    if (!line) { index++; continue; }
    if (/^[-*+]\s+/.test(line) || /^\d+[.)]\s+/.test(line)) {
      const startIndex = index;
      const ordered = /^\d+[.)]\s+/.test(line);
      const items: ReactNode[] = [];
      while (index < lines.length && (/^[-*+]\s+/.test(lines[index].trim()) || /^\d+[.)]\s+/.test(lines[index].trim()))) {
        items.push(<li key={index}>{inlineMarkdown(lines[index].trim().replace(/^(?:[-*+]|\d+[.)])\s+/, ""))}</li>);
        index++;
      }
      blocks.push(ordered ? <ol key={startIndex} className="list-decimal space-y-1 pl-5">{items}</ol> : <ul key={startIndex} className="list-disc space-y-1 pl-5">{items}</ul>);
      continue;
    }
    const heading = line.match(/^#{1,6}\s+(.+)$/);
    if (heading) blocks.push(<p key={index} className="font-semibold">{inlineMarkdown(heading[1])}</p>);
    else if (line.startsWith("> ")) blocks.push(<blockquote key={index} className="border-l-2 pl-2 text-muted-foreground">{inlineMarkdown(line.slice(2))}</blockquote>);
    else blocks.push(<p key={index}>{inlineMarkdown(line)}</p>);
    index++;
  }
  return <div className="space-y-1.5 break-words text-sm leading-relaxed select-text">{blocks}</div>;
}
