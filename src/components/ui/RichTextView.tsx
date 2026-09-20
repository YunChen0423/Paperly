"use client";

import { useEffect, useState } from "react";
import { cleanRichTextHtml, richTextPlainText, RICH_TEXT_PREFIX } from "@/lib/rich-text";

export function RichTextView({ value }: { value: string }) {
  const [safeHtml, setSafeHtml] = useState<string | null>(null);
  useEffect(() => setSafeHtml(cleanRichTextHtml(value.slice(RICH_TEXT_PREFIX.length))), [value]);
  if (safeHtml === null) return <div className="rich-text break-words text-sm leading-relaxed select-text">{richTextPlainText(value)}</div>;
  return <div className="rich-text break-words text-sm leading-relaxed select-text" dangerouslySetInnerHTML={{ __html: safeHtml }} />;
}
