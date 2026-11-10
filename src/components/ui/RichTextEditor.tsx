"use client";

import { useEffect, useRef, useState } from "react";
import { Bold, Eraser, Italic, Highlighter, Palette } from "lucide-react";
import { cleanRichTextHtml, editorHtml, RICH_TEXT_PREFIX } from "@/lib/rich-text";

export function RichTextEditor({ value, onChange, onBlur, placeholder, maxCharacters }: {
  value: string;
  onChange: (value: string) => void;
  onBlur?: (value: string) => void;
  placeholder?: string;
  maxCharacters?: number;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!editorRef.current || document.activeElement === editorRef.current) return;
    editorRef.current.innerHTML = editorHtml(value);
    setCount(Array.from(editorRef.current.textContent ?? "").length);
  }, [value]);

  function reportChange() {
    const editor = editorRef.current;
    if (!editor) return;
    setCount(Array.from(editor.textContent ?? "").length);
    onChange(`${RICH_TEXT_PREFIX}${cleanRichTextHtml(editor.innerHTML, maxCharacters)}`);
  }

  function format(command: string, argument?: string) {
    editorRef.current?.focus();
    document.execCommand(command, false, argument);
    reportChange();
  }

  const toolClass = "inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary";
  return <div onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget) && editorRef.current) onBlur?.(`${RICH_TEXT_PREFIX}${cleanRichTextHtml(editorRef.current.innerHTML, maxCharacters)}`); }} className="rounded-md border focus-within:border-primary/60">
    <div className="flex items-center gap-1 border-b px-2 py-1">
      <button type="button" className={toolClass} data-tooltip="加粗" aria-label="加粗" onMouseDown={event => event.preventDefault()} onClick={() => format("bold")}><Bold className="h-4 w-4" /></button>
      <button type="button" className={toolClass} data-tooltip="斜体" aria-label="斜体" onMouseDown={event => event.preventDefault()} onClick={() => format("italic")}><Italic className="h-4 w-4" /></button>
      <button type="button" className={toolClass} data-tooltip="棕色文字" aria-label="棕色文字" onMouseDown={event => event.preventDefault()} onClick={() => format("foreColor", "#9a541c")}><Palette className="h-4 w-4 text-amber-700" /></button>
      <button type="button" className={toolClass} data-tooltip="蓝色文字" aria-label="蓝色文字" onMouseDown={event => event.preventDefault()} onClick={() => format("foreColor", "#2864a0")}><Palette className="h-4 w-4 text-blue-700" /></button>
      <button type="button" className={toolClass} data-tooltip="浅黄底色" aria-label="浅黄底色" onMouseDown={event => event.preventDefault()} onClick={() => format("hiliteColor", "#fff0bd")}><Highlighter className="h-4 w-4 text-amber-600" /></button>
      <button type="button" className={toolClass} data-tooltip="浅蓝底色" aria-label="浅蓝底色" onMouseDown={event => event.preventDefault()} onClick={() => format("hiliteColor", "#dbeafe")}><Highlighter className="h-4 w-4 text-blue-600" /></button>
      <button type="button" className={toolClass} data-tooltip="清除格式" aria-label="清除格式" onMouseDown={event => event.preventDefault()} onClick={() => format("removeFormat")}><Eraser className="h-4 w-4" /></button>
      {maxCharacters && <span className={`ml-auto text-[11px] tabular-nums ${count > maxCharacters ? "text-destructive" : "text-muted-foreground"}`}>{count}/{maxCharacters}</span>}
    </div>
    <div ref={editorRef} contentEditable role="textbox" aria-multiline="true" aria-label={placeholder ?? "富文本编辑器"} data-placeholder={placeholder} suppressContentEditableWarning onInput={reportChange} className="rich-text min-h-28 px-3 py-2 text-sm leading-relaxed outline-none empty:before:text-muted-foreground empty:before:content-[attr(data-placeholder)]" />
  </div>;
}
