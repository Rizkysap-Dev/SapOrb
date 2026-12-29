import { AiError, type AiFetch, type AiFetchResponse } from "./types";

// biome-ignore lint/suspicious/noExplicitAny: provider payloads are read defensively.
export type Json = any;

export async function send(
  fetcher: AiFetch,
  url: string,
  headers: Record<string, string>,
  body?: unknown,
  signal?: AbortSignal,
): Promise<AiFetchResponse> {
  let response: AiFetchResponse;
  try {
    response = await fetcher(url, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? headers : { ...headers, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw new AiError("aborted", "Stopped");
    throw new AiError("network", error instanceof Error ? error.message : String(error));
  }
  if (response.ok) return response;

  const text = await response.text().catch(() => "");
  let message = text.slice(0, 300);
  try {
    const parsed = JSON.parse(text);
    const error = Array.isArray(parsed) ? parsed[0]?.error : parsed?.error;
    message = String(error?.message ?? (typeof error === "string" ? error : message));
  } catch {
    // Keep the raw text.
  }
  const status = response.status;
  const code =
    status === 401 || status === 403 || /api key/i.test(message)
      ? "auth"
      : status === 429
        ? "rate_limit"
        : status === 404
          ? "not_found"
          : status >= 500
            ? "provider"
            : "invalid";
  throw new AiError(code, message || `Request failed with ${status}`);
}

export async function getJson(fetcher: AiFetch, url: string, headers: Record<string, string>): Promise<Json> {
  const response = await send(fetcher, url, headers);
  try {
    return JSON.parse(await response.text());
  } catch {
    throw new AiError("provider", "The provider returned an unexpected response");
  }
}

/** Yields the JSON payload of each server-sent event. */
export async function* readEvents(response: AiFetchResponse, signal?: AbortSignal): AsyncGenerator<Json> {
  let buffer = "";
  const parse = function* (block: string) {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (!data || data === "[DONE]") return;
    try {
      yield JSON.parse(data);
    } catch {
      // Ignore keep-alives and partial noise.
    }
  };
  const drain = function* () {
    for (;;) {
      const match = /\r?\n\r?\n/.exec(buffer);
      if (!match) return;
      const block = buffer.slice(0, match.index);
      buffer = buffer.slice(match.index + match[0].length);
      yield* parse(block);
    }
  };

  if (!response.body) {
    buffer = await response.text();
    yield* drain();
  } else {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) buffer += decoder.decode(value, { stream: true });
        yield* drain();
      }
      buffer += decoder.decode();
      yield* drain();
    } catch (error) {
      if (signal?.aborted) throw new AiError("aborted", "Stopped");
      if (error instanceof AiError) throw error;
      throw new AiError("network", error instanceof Error ? error.message : String(error));
    } finally {
      reader.releaseLock();
    }
  }
  if (buffer.trim()) yield* parse(buffer);
  if (signal?.aborted) throw new AiError("aborted", "Stopped");
}

export function parseArguments(value: unknown): unknown {
  if (value && typeof value === "object") return value;
  if (typeof value !== "string" || !value.trim()) return {};
  try {
    return JSON.parse(value);
  } catch {
    return { __invalid: value };
  }
}

export function streamError(event: Json): AiError {
  const error = event?.error ?? event?.response?.error ?? event;
  return new AiError("provider", String(error?.message ?? "The provider stopped unexpectedly"));
}
