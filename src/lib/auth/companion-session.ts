export const COMPANION_SESSION_COOKIE = "paperly_companion_session";

type CompanionTokenKind = "ticket" | "session";

type CompanionTokenPayload = {
  kind: CompanionTokenKind;
  exp: number;
  userId: string;
};

function signingSecret(): string {
  const secret = process.env.COMPANION_SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("Companion session signing secret is not configured");
  return secret;
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function decodeBase64Url(value: string): ArrayBuffer {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0)).buffer;
}

async function hmacKey(): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(signingSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function createCompanionToken(
  kind: CompanionTokenKind,
  userId: string,
  lifetimeSeconds: number,
): Promise<string> {
  const payload: CompanionTokenPayload = {
    kind,
    userId,
    exp: Math.floor(Date.now() / 1000) + lifetimeSeconds,
  };
  const encodedPayload = encodeBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(), new TextEncoder().encode(encodedPayload));
  return `${encodedPayload}.${encodeBase64Url(new Uint8Array(signature))}`;
}

export async function verifyCompanionToken(
  token: string | undefined,
  expectedKind: CompanionTokenKind,
): Promise<CompanionTokenPayload | null> {
  if (!token) return null;
  const [encodedPayload, encodedSignature, extra] = token.split(".");
  if (!encodedPayload || !encodedSignature || extra) return null;
  try {
    const valid = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(),
      decodeBase64Url(encodedSignature),
      new TextEncoder().encode(encodedPayload),
    );
    if (!valid) return null;
    const parsed = JSON.parse(new TextDecoder().decode(decodeBase64Url(encodedPayload))) as Partial<CompanionTokenPayload>;
    if (parsed.kind !== expectedKind || typeof parsed.userId !== "string" || !parsed.userId) return null;
    if (typeof parsed.exp !== "number" || parsed.exp <= Math.floor(Date.now() / 1000)) return null;
    return parsed as CompanionTokenPayload;
  } catch {
    return null;
  }
}
