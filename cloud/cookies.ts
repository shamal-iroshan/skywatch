// Starlink session cookies, merged the way a browser's cookie jar would.

/** The long-lived part of the session. Without it no token refresh is possible. */
export const SSO_COOKIE_RE = /Starlink\.Com\.Sso=/;

/** Every Set-Cookie on a response. Browser fetch hides them, so there this is
 *  always empty (the extension relies on the browser's own jar instead). */
export function setCookiesOf(response: Response): string[] {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === "function") return headers.getSetCookie();
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

function isExpiredCookie(attributes: readonly string[], nowMs: number): boolean {
  let expiresMs: number | null = null;
  for (const attribute of attributes) {
    const separator = attribute.indexOf("=");
    if (separator < 0) continue;
    const key = attribute.slice(0, separator).trim().toLowerCase();
    const value = attribute.slice(separator + 1).trim();
    // Max-Age wins over Expires.
    if (key === "max-age") return Number(value) <= 0;
    if (key === "expires") expiresMs = Date.parse(value);
  }
  return expiresMs !== null && Number.isFinite(expiresMs) && expiresMs <= nowMs;
}

/**
 * Apply Set-Cookie lines to a Cookie header: same name replaces, a new name is
 * added, an expired one is removed. Starlink splits large tokens into a
 * `chunks-N` marker plus `…C1`…`CN` pieces and resends all of them on each
 * refresh, so every piece must be replaced together.
 */
export function mergeSetCookies(
  cookieHeader: string,
  setCookies: readonly string[],
  nowMs: number = Date.now(),
): string {
  if (setCookies.length === 0) return cookieHeader;
  const jar = new Map<string, string>();
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator <= 0) continue;
    jar.set(part.slice(0, separator).trim(), part.slice(separator + 1).trim());
  }
  for (const line of setCookies) {
    const [pair, ...attributes] = line.split(";");
    const separator = pair.indexOf("=");
    if (separator <= 0) continue;
    const name = pair.slice(0, separator).trim();
    if (isExpiredCookie(attributes, nowMs)) jar.delete(name);
    else jar.set(name, pair.slice(separator + 1).trim());
  }
  return [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
}
