export const RICH_TEXT_PREFIX = "<!--paperly-richtext:v1-->";

export function isRichText(value: string): boolean {
  return value.startsWith(RICH_TEXT_PREFIX);
}

function safeColor(value: string): string | null {
  const color = value.trim().toLowerCase();
  return /^(?:#[0-9a-f]{3,8}|rgba?\([\d\s,.]+\))$/.test(color) ? color : null;
}

/** Rebuild the editable DOM from an allowlist; never persist pasted scripts or event handlers. */
export function cleanRichTextHtml(html: string, maxCharacters = Infinity): string {
  const source = new DOMParser().parseFromString(html, "text/html");
  const output = document.createElement("div");
  let remaining = maxCharacters;
  const allowed = new Set(["P", "DIV", "BR", "STRONG", "B", "EM", "I", "UL", "OL", "LI", "SPAN", "FONT"]);

  function append(node: Node, parent: Node) {
    if (remaining <= 0) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const chars = Array.from(node.textContent ?? "");
      const accepted = chars.slice(0, remaining).join("");
      remaining -= Math.min(remaining, chars.length);
      parent.appendChild(document.createTextNode(accepted));
      return;
    }
    if (!(node instanceof Element)) return;
    if (!allowed.has(node.tagName)) {
      if (["SCRIPT", "STYLE", "IFRAME", "OBJECT", "SVG", "MATH"].includes(node.tagName)) return;
      for (const child of Array.from(node.childNodes)) append(child, parent);
      return;
    }
    const tag = node.tagName === "DIV" ? "p" : node.tagName === "FONT" ? "span" : node.tagName.toLowerCase();
    const clean = document.createElement(tag);
    if (node instanceof HTMLElement && clean instanceof HTMLElement) {
      const color = safeColor(node.style.color || (node.tagName === "FONT" ? node.getAttribute("color") ?? "" : ""));
      const background = safeColor(node.style.backgroundColor);
      if (color) clean.style.color = color;
      if (background) clean.style.backgroundColor = background;
    }
    parent.appendChild(clean);
    if (tag !== "br") for (const child of Array.from(node.childNodes)) append(child, clean);
  }
  for (const child of Array.from(source.body.childNodes)) append(child, output);
  return output.innerHTML;
}

export function editorHtml(value: string): string {
  if (isRichText(value)) return cleanRichTextHtml(value.slice(RICH_TEXT_PREFIX.length));
  const escaped = value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const inline = (line: string) => line.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/\*([^*]+)\*/g, "<em>$1</em>").replace(/`([^`]+)`/g, "<span>$1</span>");
  return escaped.split(/\r?\n/).map(line => {
    const trimmed = line.trim();
    if (/^#{1,6}\s+/.test(trimmed)) return `<p><strong>${inline(trimmed.replace(/^#{1,6}\s+/, ""))}</strong></p>`;
    if (/^[-*+]\s+/.test(trimmed)) return `<p>• ${inline(trimmed.replace(/^[-*+]\s+/, ""))}</p>`;
    return `<p>${inline(line) || "<br>"}</p>`;
  }).join("");
}

export function richTextPlainText(value: string): string {
  if (!isRichText(value)) return value;
  return value.slice(RICH_TEXT_PREFIX.length).replace(/<\/?(?:p|div|li|br|ul|ol)(?:\s[^>]*)?>/gi, " ").replace(/<[^>]*>/g, "").replace(/&(?:nbsp|amp|lt|gt|quot);/g, " ").replace(/\s+/g, " ").trim();
}
