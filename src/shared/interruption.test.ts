import { describe, expect, it } from "vitest";
import { detectInterruptionSignal } from "./interruption";

describe("site interruption detection", () => {
  it("ignores ordinary long pages that mention captchas", () => {
    expect(
      detectInterruptionSignal({
        url: "https://example.com/blog/captchas-explained",
        title: "A history of captchas",
        text: "Captchas are a common security tool. ".repeat(400),
      }),
    ).toBeNull();
  });

  it("detects a short captcha challenge with a challenge frame", () => {
    const result = detectInterruptionSignal({
      url: "https://example.com/products/1",
      title: "Just a moment...",
      text: "Verify you are human by completing the action below.",
      hasChallengeFrame: true,
    });
    expect(result?.kind).toBe("captcha");
    expect(result?.message).toMatch(/robot or human check/i);
  });

  it("detects rate limiting from the title or short body", () => {
    const result = detectInterruptionSignal({
      url: "https://example.com/products/1",
      title: "429 Too Many Requests",
      text: "Too many requests. Please wait before retrying.",
    });
    expect(result?.kind).toBe("rate_limit");
    expect(result?.message).toMatch(/rate-limited/i);
  });

  it("detects access blocks and generic security challenges", () => {
    expect(
      detectInterruptionSignal({
        url: "https://example.com/products/1",
        title: "Access denied",
        text: "You do not have access to this resource.",
      })?.kind,
    ).toBe("access_denied");

    expect(
      detectInterruptionSignal({
        url: "https://example.com/cdn-cgi/challenge-platform/h/b",
        title: "Checking your browser",
        text: "Checking if the site connection is secure.",
        hasChallengeForm: true,
      })?.kind,
    ).toBe("captcha");
  });

  it("does not pause on a normal product page", () => {
    expect(
      detectInterruptionSignal({
        url: "https://example.com/products/1",
        title: "Drift Speaker",
        text: "The Drift Speaker is in stock and ready to ship. It includes a two-year warranty.",
      }),
    ).toBeNull();
  });
});
