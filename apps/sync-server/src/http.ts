import type { z } from "zod";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

const MAX_BODY = 20 * 1024 * 1024;

export async function readJson(request: Request): Promise<unknown> {
  const length = Number(request.headers.get("Content-Length") ?? 0);
  if (length > MAX_BODY) throw new HttpError(413, "too_large", "Request body is too large");
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError(413, "too_large", "Request body is too large");
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "invalid", "Request body is not valid JSON");
  }
}

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new HttpError(
      400,
      "invalid",
      issue ? `${issue.path.join(".")}: ${issue.message}` : "Invalid input",
    );
  }
  return result.data;
}

export function bearer(request: Request): string | null {
  const header = request.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match?.[1] ?? null;
}
