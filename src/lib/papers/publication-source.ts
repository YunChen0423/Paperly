const VENUES = "IASDR|ServDes|CHI|DIS|CSCW|UIST|IUI|FAccT|NeurIPS|ICML|ICLR|ACL|EMNLP|CVPR|ICCV|ECCV|SIGGRAPH";

/** Normalize only recognizable conference names; leave journals and custom sources intact. */
export function normalizePublicationSource(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  const text = value.replace(/-\s*\n\s*/g, "").replace(/\s+/g, " ").trim();
  const match = text.match(new RegExp(`\\b(${VENUES})\\s*['’‘ʼ´-]?\\s*(20\\d{2}|\\d{2})(?!\\d)`, "i"))
    ?? text.match(new RegExp(`\\b(20\\d{2})\\s+(${VENUES})\\b`, "i"));
  if (match) {
    const reversed = /^20\d{2}$/.test(match[1]);
    const name = reversed ? match[2] : match[1];
    const year = reversed ? match[1] : match[2];
    const canonical = VENUES.split("|").find(v => v.toLowerCase() === name.toLowerCase())!;
    return `${canonical} ${year.length === 2 ? `20${year}` : year}`;
  }
  const chi = text.match(/(?:proceedings of (?:the )?)?(20\d{2})?\s*(?:ACM\s+)?(?:CHI\s+)?Conference on Human Factors in (?:Computing Systems|Com-?$)/i);
  if (chi) return chi[1] ? `CHI ${chi[1]}` : "CHI";
  return text;
}

export function conferenceFromText(text: string): string | null {
  // Prefer publisher front matter over mentions/citations in the body.
  for (const line of text.slice(0, 6000).split(/\n/)) {
    const normalized = normalizePublicationSource(line);
    if (normalized && new RegExp(`^(?:${VENUES})(?: 20\\d{2})?$`, "i").test(normalized)) return normalized;
  }
  return null;
}
