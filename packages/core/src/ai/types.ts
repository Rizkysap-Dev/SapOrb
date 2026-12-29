import type { AiProviderId } from "@saporb/contracts";

export interface AiConnection {
  provider: AiProviderId;
  apiKey: string;
  /** Base URL for OpenAI-compatible providers. */
  baseUrl?: string;
}

export interface AiImage {
  mimeType: string;
  base64: string;
}

export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}

export interface ToolResult {
  id: string;
  name: string;
  output: string;
  isError?: boolean;
}

export type AiTurn =
  | { role: "user"; text: string; image?: AiImage }
  | {
      role: "assistant";
      text: string;
      toolCalls?: ToolCall[];
      /** The provider's own output, replayed unchanged within the same exchange. */
      raw?: unknown[];
    }
  | { role: "tool"; results: ToolResult[] };

export interface AiTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface AiRequest {
  model: string;
  system: string;
  turns: AiTurn[];
  tools: AiTool[];
  signal?: AbortSignal;
  onText?: (delta: string) => void;
}

export interface AiResponse {
  text: string;
  toolCalls: ToolCall[];
  raw: unknown[];
}

export interface AiModel {
  id: string;
  label: string;
}

export type AiErrorCode =
  | "auth"
  | "rate_limit"
  | "not_found"
  | "network"
  | "invalid"
  | "provider"
  | "aborted";

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AiError";
  }
}

export interface AiFetchResponse {
  ok: boolean;
  status: number;
  text(): Promise<string>;
  body: {
    getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; releaseLock(): void };
  } | null;
}

export type AiFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<AiFetchResponse>;

export interface AiClient {
  listModels(): Promise<AiModel[]>;
  complete(request: AiRequest): Promise<AiResponse>;
}
