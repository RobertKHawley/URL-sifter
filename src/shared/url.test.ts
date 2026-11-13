import { describe, expect, it } from "vitest";
import { normalizeUrl, parseHttpUrl } from "./url";

describe("URL helpers", () => {
  it("accepts only http and https URLs", () => {
    expect(parseHttpUrl("https://example.com/pages/1")?.normalized).toBe(
      "https://example.com/pages/1",
    );
    expect(parseHttpUrl("http://example.com")?.normalized).toBe("http://example.com/");
    expect(parseHttpUrl("javascript:alert(1)")).toBeNull();
    expect(parseHttpUrl("file:///tmp/page.html")).toBeNull();
    expect(parseHttpUrl("not a url")).toBeNull();
    expect(parseHttpUrl("   ")).toBeNull();
  });

  it("normalizes host case, trailing slashes, and fragments", () => {
    const url = new URL("https://Example.COM/pages/123/#apply");
    expect(normalizeUrl(url)).toBe("https://example.com/pages/123");
  });

  it("keeps the root path", () => {
    const url = new URL("HTTPS://Example.com/");
    expect(normalizeUrl(url)).toBe("https://example.com/");
  });

  it("trims surrounding whitespace", () => {
    expect(parseHttpUrl("  https://example.com/page  ")?.href).toBe("https://example.com/page");
  });
});
