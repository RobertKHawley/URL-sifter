export interface ParsedUrl {
  href: string;
  normalized: string;
}

export function parseHttpUrl(value: string): ParsedUrl | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return { href: url.href, normalized: normalizeUrl(url) };
  } catch {
    return null;
  }
}

export function normalizeUrl(url: URL): string {
  const copy = new URL(url.href);
  copy.hash = "";
  copy.hostname = copy.hostname.toLocaleLowerCase();
  if (copy.pathname !== "/" && copy.pathname.endsWith("/")) {
    copy.pathname = copy.pathname.replace(/\/+$/, "");
  }
  return copy.href;
}
