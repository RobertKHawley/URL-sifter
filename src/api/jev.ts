import { JEV_MAX_RETRIES, JEV_TIMEOUT_MS } from "../shared/constants";
import type {
  JevQuestions,
  ModelInfo,
  ModelsResponse,
  SystemOneRequest,
  SystemOneResponse,
} from "../shared/jev";

export type JevErrorCode =
  | "config"
  | "auth"
  | "rate_limit"
  | "server"
  | "network"
  | "timeout"
  | "aborted"
  | "bad_request"
  | "invalid_response";

export class JevError extends Error {
  readonly code: JevErrorCode;
  readonly status?: number;
  readonly retryable: boolean;
  readonly detail?: unknown;

  constructor(
    code: JevErrorCode,
    message: string,
    options: { status?: number; retryable?: boolean; detail?: unknown; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = "JevError";
    this.code = code;
    this.status = options.status;
    this.retryable = options.retryable ?? false;
    this.detail = options.detail;
  }
}

export interface JevClientConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  fetchImpl?: typeof fetch;
  sleepImpl?: (milliseconds: number, signal?: AbortSignal) => Promise<void>;
  timeoutMs?: number;
  maxAttempts?: number;
}

export interface AskResult {
  request: SystemOneRequest;
  response: SystemOneResponse;
}

export class JevClient {
  private readonly config: JevClientConfig;
  private readonly fetchImpl: typeof fetch;
  private readonly sleepImpl: (milliseconds: number, signal?: AbortSignal) => Promise<void>;

  constructor(config: JevClientConfig) {
    this.config = config;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.sleepImpl = config.sleepImpl ?? sleep;
  }

  async ask(
    state: unknown,
    questions: JevQuestions,
    signal?: AbortSignal,
  ): Promise<AskResult> {
    const request: SystemOneRequest = {
      model: this.config.model,
      state,
      questions,
    };
    const response = await this.requestJson<SystemOneResponse>(
      "/v1/systemone",
      {
        method: "POST",
        body: JSON.stringify(request),
      },
      signal,
    );
    validateAnswers(questions, response);
    return { request, response };
  }

  async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
    const response = await this.requestJson<ModelsResponse>("/v1/models", { method: "GET" }, signal);
    if (!Array.isArray(response.models)) {
      throw new JevError("invalid_response", "The TypeSafe models endpoint returned an unexpected shape.");
    }
    return response.models;
  }

  private async requestJson<T>(
    path: string,
    init: { method: "GET" | "POST"; body?: string },
    signal?: AbortSignal,
  ): Promise<T> {
    const baseUrl = normalizeBaseUrl(this.config.baseUrl);
    const url = `${baseUrl}${path}`;
    const maxAttempts = Math.max(1, this.config.maxAttempts ?? JEV_MAX_RETRIES);

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      throwIfAborted(signal);
      let response: Response;
      try {
        response = await fetchWithTimeout(
          this.fetchImpl,
          url,
          {
            method: init.method,
            headers: {
              Authorization: `Bearer ${this.config.apiKey}`,
              Accept: "application/json",
              ...(init.body ? { "Content-Type": "application/json" } : {}),
            },
            body: init.body,
          },
          this.config.timeoutMs ?? JEV_TIMEOUT_MS,
          signal,
        );
      } catch (error) {
        if (error instanceof JevError) throw error;
        throw new JevError("network", describeNetworkError(error), { cause: error });
      }

      const text = await response.text();
      const body = parseBody(text);
      if (response.ok) {
        return body as T;
      }

      const error = buildApiError(response.status, body, response.headers);
      if (!error.retryable || attempt === maxAttempts - 1) throw error;

      const retryAfter = parseRetryAfter(response.headers.get("retry-after"));
      const backoff = retryAfter ?? Math.min(8000, 600 * 2 ** attempt + Math.random() * 250);
      await this.sleepImpl(backoff, signal);
    }

    throw new JevError("server", "TypeSafe did not answer after several attempts.", { retryable: false });
  }
}

export function normalizeBaseUrl(input: string): string {
  let value = input.trim();
  if (!value) throw new JevError("config", "TypeSafe base URL is required.");
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    if (!/^https?:\/\//i.test(value)) {
      throw new JevError("config", "TypeSafe base URL must use http or https.");
    }
  } else {
    value = `https://${value}`;
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new JevError("config", "TypeSafe base URL is not a valid URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new JevError("config", "TypeSafe base URL must use http or https.");
  }

  let pathname = url.pathname.replace(/\/+$/, "");
  pathname = pathname.replace(/\/v1\/systemone$/i, "");
  url.pathname = pathname || "/";
  url.search = "";
  url.hash = "";

  const normalized = url.toString();
  return normalized.replace(/\/$/, "");
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new JevError("aborted", "The request was paused.", {
      cause: signal.reason,
    });
  }
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<Response> {
  throwIfAborted(signal);
  const controller = new AbortController();
  const onAbort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => {
    controller.abort(new DOMException("TypeSafe request timed out.", "TimeoutError"));
  }, timeoutMs);

  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (signal?.aborted) {
      throw new JevError("aborted", "The request was paused.", { cause: error });
    }
    if (controller.signal.aborted) {
      throw new JevError("timeout", "TypeSafe did not respond before the request timed out.", {
        cause: error,
      });
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

function parseBody(text: string): unknown {
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { detail: text.slice(0, 1000) };
  }
}

function buildApiError(status: number, body: unknown, headers: Headers): JevError {
  const detail = getDetail(body);
  const detailText = typeof detail === "string" ? detail : "";
  const code: JevErrorCode =
    status === 401 || status === 403
      ? "auth"
      : status === 429
        ? "rate_limit"
        : status >= 500
          ? "server"
          : "bad_request";
  const retryable = status === 429 || status === 529 || (status >= 500 && status !== 501 && status !== 505);
  const retryHint = retryable ? retryAfterHint(headers.get("retry-after")) : "";
  const message =
    status === 401
      ? "TypeSafe rejected the API key. Check it in Settings."
      : detailText || `TypeSafe returned HTTP ${status}.`;

  return new JevError(code, `${message}${retryHint}`, {
    status,
    retryable,
    detail,
  });
}

function getDetail(body: unknown): unknown {
  if (!body || typeof body !== "object") return undefined;
  const detail = (body as { detail?: unknown }).detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .slice(0, 5)
      .map((entry) => {
        if (!entry || typeof entry !== "object") return String(entry);
        const item = entry as { loc?: unknown; msg?: unknown };
        const location = Array.isArray(item.loc) ? item.loc.join(".") : "";
        return `${location ? `${location}: ` : ""}${String(item.msg ?? "Invalid value")}`;
      })
      .join("; ");
  }
  if (detail && typeof detail === "object") {
    return JSON.stringify(detail).slice(0, 1000);
  }
  return undefined;
}

function retryAfterHint(value: string | null): string {
  if (!value) return "";
  return " It will be retried automatically.";
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return null;
}

function describeNetworkError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "TypeError") {
      return "Could not reach TypeSafe. Check the base URL, network, and host permissions.";
    }
    return error.message;
  }
  return "Could not reach TypeSafe.";
}

function validateAnswers(questions: JevQuestions, response: SystemOneResponse): void {
  if (!response || typeof response !== "object" || !response.answers) {
    throw new JevError("invalid_response", "TypeSafe returned no answers.");
  }

  for (const [key, question] of Object.entries(questions)) {
    const answer = response.answers[key];
    if (!answer) {
      throw new JevError("invalid_response", `TypeSafe did not answer the \"${key}\" question.`);
    }
    if (question.type === "noul") {
      if (answer.type !== "noul" || typeof answer.noul !== "number") {
        throw new JevError("invalid_response", `TypeSafe returned the wrong answer type for \"${key}\".`);
      }
    } else if (question.type === "choice") {
      if (
        answer.type !== "choice" ||
        typeof answer.choice !== "string" ||
        typeof answer.probabilities !== "object"
      ) {
        throw new JevError("invalid_response", `TypeSafe returned the wrong answer type for \"${key}\".`);
      }
    }
  }
}

export function isJevError(value: unknown): value is JevError {
  return value instanceof JevError;
}

export async function sleep(milliseconds: number, signal?: AbortSignal): Promise<void> {
  if (milliseconds <= 0) {
    throwIfAborted(signal);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new JevError("aborted", "The delay was cancelled.", { cause: signal?.reason }));
    };
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
