import { describe, expect, it, vi } from "vitest";
import { JevClient, JevError, normalizeBaseUrl } from "./jev";

function successResponse(answers: Record<string, unknown>) {
  return new Response(
    JSON.stringify({
      model: "jev-1.14.0",
      answers,
      usage: { input_tokens: 10, output_tokens: 2 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

describe("normalizeBaseUrl", () => {
  it("adds a scheme and strips trailing slashes and endpoint paths", () => {
    expect(normalizeBaseUrl("api.typesafe.ai")).toBe("https://api.typesafe.ai");
    expect(normalizeBaseUrl("https://api.typesafe.ai/")).toBe("https://api.typesafe.ai");
    expect(normalizeBaseUrl("https://api.typesafe.ai/v1/systemone")).toBe(
      "https://api.typesafe.ai",
    );
    expect(normalizeBaseUrl("http://localhost:8787/proxy/")).toBe("http://localhost:8787/proxy");
  });

  it("rejects empty and non-http URLs", () => {
    expect(() => normalizeBaseUrl("")).toThrow(JevError);
    expect(() => normalizeBaseUrl("ftp://example.com")).toThrow(JevError);
  });
});

describe("JevClient", () => {
  it("sends an authenticated request and parses a Noul answer", async () => {
    const mockFetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      successResponse({ in_stock: { type: "noul", noul: 0.87 } }),
    );
    const client = new JevClient({
      apiKey: "secret-key",
      baseUrl: "https://api.typesafe.ai",
      model: "jev-latest",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const result = await client.ask(
      { row: { Name: "Aurora Headphones" } },
      { in_stock: { type: "noul", instructions: "Is this item in stock?" } },
    );

    expect(result.response.answers.in_stock).toEqual({ type: "noul", noul: 0.87 });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://api.typesafe.ai/v1/systemone");
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer secret-key");
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({
      model: "jev-latest",
      state: { row: { Name: "Aurora Headphones" } },
      questions: { in_stock: { type: "noul", instructions: "Is this item in stock?" } },
    });
  });

  it("retries a 429 and follows Retry-After", async () => {
    let calls = 0;
    const mockFetch = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ detail: "slow down" }), {
          status: 429,
          headers: { "retry-after": "0" },
        });
      }
      return successResponse({ q: { type: "noul", noul: 0.5 } });
    });
    const sleepImpl = vi.fn(async () => undefined);
    const client = new JevClient({
      apiKey: "key",
      baseUrl: "https://api.typesafe.ai",
      model: "jev-latest",
      fetchImpl: mockFetch as unknown as typeof fetch,
      sleepImpl,
    });

    const result = await client.ask({}, { q: { type: "noul", instructions: "Test?" } });
    expect(result.response.answers.q).toMatchObject({ noul: 0.5 });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(sleepImpl).toHaveBeenCalledWith(0, undefined);
  });

  it("does not retry an authentication failure", async () => {
    const mockFetch = vi.fn(async () =>
      new Response(JSON.stringify({ detail: "Invalid API key" }), { status: 401 }),
    );
    const client = new JevClient({
      apiKey: "bad",
      baseUrl: "https://api.typesafe.ai",
      model: "jev-latest",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    await expect(
      client.ask({}, { q: { type: "noul", instructions: "Test?" } }),
    ).rejects.toMatchObject({
      code: "auth",
      status: 401,
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("rejects incomplete answers as an invalid response", async () => {
    const mockFetch = vi.fn(async () => successResponse({ other: { type: "noul", noul: 0.5 } }));
    const client = new JevClient({
      apiKey: "key",
      baseUrl: "https://api.typesafe.ai",
      model: "jev-latest",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    await expect(
      client.ask({}, { missing: { type: "noul", instructions: "Test?" } }),
    ).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("lists models with the same authentication", async () => {
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          models: [
            { name: "jev-latest", description: "Newest", release_date: "2026-10-14" },
          ],
        }),
        { status: 200 },
      ),
    );
    const client = new JevClient({
      apiKey: "key",
      baseUrl: "https://api.typesafe.ai",
      model: "jev-latest",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    await expect(client.listModels()).resolves.toEqual([
      { name: "jev-latest", description: "Newest", release_date: "2026-10-14" },
    ]);
  });

  it("surfaces an aborted user request as a pause, not an answer", async () => {
    const mockFetch = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );
    const client = new JevClient({
      apiKey: "key",
      baseUrl: "https://api.typesafe.ai",
      model: "jev-latest",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    const controller = new AbortController();
    const promise = client.ask({}, { q: { type: "noul", instructions: "Test?" } }, controller.signal);
    controller.abort();

    await expect(promise).rejects.toMatchObject({ code: "aborted" });
  });
});
