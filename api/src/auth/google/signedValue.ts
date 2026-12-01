// A small signed value for cookies: base64url(JSON) + "." + base64url(HMAC-SHA256). Used for the session and for the short-lived
// sign-in state. It uses WebCrypto, which both the Worker and Node have. The key is a Worker secret (SESSION_KEY), never in the repo.
// The signature is compared by the crypto API itself (constant time). Nothing here reads a setting or has a test-only path (hard rule 9).

const encoder = new TextEncoder();

export function toBase64Url(bytes: ArrayBuffer | Uint8Array): string {
  const array = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let text = "";
  for (const byte of array) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(text: string): Uint8Array | undefined {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return undefined;
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return undefined;
  }
}

const hmacKey = (secret: string, usage: "sign" | "verify") => crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [usage]);

export async function signValue(payload: unknown, secret: string): Promise<string> {
  const body = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret, "sign"), encoder.encode(body));
  return `${body}.${toBase64Url(signature)}`;
}

/** The payload if the signature is valid for this secret, otherwise undefined. It says nothing about why. */
export async function verifyValue(value: string, secret: string): Promise<unknown> {
  const parts = value.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return undefined;
  const signature = fromBase64Url(parts[1]);
  if (!signature) return undefined;
  const valid = await crypto.subtle.verify("HMAC", await hmacKey(secret, "verify"), signature as BufferSource, encoder.encode(parts[0]));
  if (!valid) return undefined;
  const body = fromBase64Url(parts[0]);
  if (!body) return undefined;
  try {
    return JSON.parse(new TextDecoder().decode(body)) as unknown;
  } catch {
    return undefined;
  }
}

/** One cookie's value from a Cookie header, or undefined. */
export function readCookie(header: string | null | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return undefined;
}
