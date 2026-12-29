import { getJson, type Json, parseArguments, readEvents, send, streamError } from "./http";
import {
  type AiClient,
  type AiConnection,
  AiError,
  type AiFetch,
  type AiRequest,
  type AiTurn,
  type ToolCall,
} from "./types";

const MAX_OUTPUT_TOKENS = 8192;

function collector(request: AiRequest) {
  let text = "";
  return {
    add(delta: unknown) {
      if (typeof delta !== "string" || !delta) return;
      text += delta;
      request.onText?.(delta);
    },
    get text() {
      return text;
    },
  };
}

const dataUrl = (image: { mimeType: string; base64: string }) =>
  `data:${image.mimeType};base64,${image.base64}`;

// OpenAI Responses API

function openAiInput(turns: AiTurn[]): unknown[] {
  const input: unknown[] = [];
  for (const turn of turns) {
    if (turn.role === "user") {
      input.push({
        role: "user",
        content: [
          { type: "input_text", text: turn.text },
          ...(turn.image ? [{ type: "input_image", image_url: dataUrl(turn.image) }] : []),
        ],
      });
    } else if (turn.role === "assistant") {
      if (turn.raw) input.push(...turn.raw);
      else if (turn.text) input.push({ role: "assistant", content: turn.text });
    } else {
      for (const result of turn.results) {
        input.push({ type: "function_call_output", call_id: result.id, output: result.output });
      }
    }
  }
  return input;
}

function replayable(item: Json): Json {
  const { created_by: _, ...rest } = item;
  return rest;
}

function openAiClient(connection: AiConnection, fetcher: AiFetch): AiClient {
  const base = "https://api.openai.com/v1";
  const headers = { Authorization: `Bearer ${connection.apiKey}` };
  return {
    async listModels() {
      const body = await getJson(fetcher, `${base}/models`, headers);
      return ((body.data ?? []) as Json[])
        .filter((model) => /^(gpt|o\d|chatgpt)/.test(model.id))
        .filter(
          (model) =>
            !/(audio|realtime|tts|transcribe|image|embedding|search|moderation|instruct)/.test(model.id),
        )
        .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
        .map((model) => ({ id: model.id, label: model.id }));
    },
    async complete(request) {
      const response = await send(
        fetcher,
        `${base}/responses`,
        headers,
        {
          model: request.model,
          instructions: request.system,
          input: openAiInput(request.turns),
          stream: true,
          store: false,
          ...(request.tools.length
            ? {
                tools: request.tools.map((tool) => ({
                  type: "function",
                  name: tool.name,
                  description: tool.description,
                  parameters: tool.parameters,
                  strict: false,
                })),
              }
            : {}),
        },
        request.signal,
      );
      const text = collector(request);
      const raw: Json[] = [];
      for await (const event of readEvents(response, request.signal)) {
        if (event.type === "response.output_text.delta" || event.type === "response.refusal.delta") {
          text.add(event.delta);
        } else if (event.type === "response.output_item.done" && event.item) {
          raw.push(replayable(event.item));
        } else if (event.type === "error" || event.type === "response.failed") {
          throw streamError(event);
        }
      }
      const toolCalls = raw
        .filter((item) => item.type === "function_call")
        .map((item) => ({ id: item.call_id, name: item.name, input: parseArguments(item.arguments) }));
      return { text: text.text, toolCalls, raw };
    },
  };
}

// Chat Completions for OpenRouter and compatible servers

function chatMessages(system: string, turns: AiTurn[]): unknown[] {
  const messages: unknown[] = [{ role: "system", content: system }];
  for (const turn of turns) {
    if (turn.role === "user") {
      messages.push({
        role: "user",
        content: turn.image
          ? [
              { type: "text", text: turn.text },
              { type: "image_url", image_url: { url: dataUrl(turn.image) } },
            ]
          : turn.text,
      });
    } else if (turn.role === "assistant") {
      if (turn.raw) messages.push(...turn.raw);
      else if (turn.text) messages.push({ role: "assistant", content: turn.text });
    } else {
      for (const result of turn.results) {
        messages.push({ role: "tool", tool_call_id: result.id, content: result.output });
      }
    }
  }
  return messages;
}

function chatCompletionsClient(connection: AiConnection, fetcher: AiFetch, base: string): AiClient {
  const headers: Record<string, string> = connection.apiKey
    ? { Authorization: `Bearer ${connection.apiKey}` }
    : {};
  return {
    async listModels() {
      // OpenRouter lists models without checking the key.
      if (connection.provider === "openrouter") await getJson(fetcher, `${base}/key`, headers);
      const body = await getJson(fetcher, `${base}/models`, headers);
      return ((body.data ?? []) as Json[])
        .filter((model) => typeof model.id === "string")
        .filter(
          (model) =>
            !Array.isArray(model.supported_parameters) || model.supported_parameters.includes("tools"),
        )
        .map((model) => ({ id: model.id, label: model.name ?? model.id }))
        .sort((a, b) => a.label.localeCompare(b.label));
    },
    async complete(request) {
      const response = await send(
        fetcher,
        `${base}/chat/completions`,
        headers,
        {
          model: request.model,
          messages: chatMessages(request.system, request.turns),
          stream: true,
          ...(request.tools.length
            ? {
                tools: request.tools.map((tool) => ({
                  type: "function",
                  function: { name: tool.name, description: tool.description, parameters: tool.parameters },
                })),
              }
            : {}),
        },
        request.signal,
      );
      const text = collector(request);
      const calls = new Map<number, { id: string; name: string; args: string }>();
      for await (const event of readEvents(response, request.signal)) {
        if (event.error) throw streamError(event);
        const delta = event.choices?.[0]?.delta;
        if (!delta) continue;
        text.add(delta.content);
        for (const part of delta.tool_calls ?? []) {
          const index = part.index ?? calls.size;
          const call = calls.get(index) ?? { id: "", name: "", args: "" };
          if (part.id) call.id = part.id;
          if (part.function?.name) call.name += part.function.name;
          if (part.function?.arguments) call.args += part.function.arguments;
          calls.set(index, call);
        }
      }
      const ordered = [...calls.entries()]
        .sort(([a], [b]) => a - b)
        .map(([index, call]) => ({ ...call, id: call.id || `call_${index}` }));
      const toolCalls = ordered.map((call) => ({
        id: call.id,
        name: call.name,
        input: parseArguments(call.args),
      }));
      const message = {
        role: "assistant",
        content: text.text || null,
        ...(ordered.length
          ? {
              tool_calls: ordered.map((call) => ({
                id: call.id,
                type: "function",
                function: { name: call.name, arguments: call.args || "{}" },
              })),
            }
          : {}),
      };
      return { text: text.text, toolCalls, raw: [message] };
    },
  };
}

// Anthropic Messages API

function claudeMessages(turns: AiTurn[]): unknown[] {
  const messages: unknown[] = [];
  for (const turn of turns) {
    if (turn.role === "user") {
      messages.push({
        role: "user",
        content: [
          ...(turn.image
            ? [
                {
                  type: "image",
                  source: { type: "base64", media_type: turn.image.mimeType, data: turn.image.base64 },
                },
              ]
            : []),
          { type: "text", text: turn.text },
        ],
      });
    } else if (turn.role === "assistant") {
      if (turn.raw?.length) messages.push({ role: "assistant", content: turn.raw });
      else if (turn.text) messages.push({ role: "assistant", content: turn.text });
    } else {
      messages.push({
        role: "user",
        content: turn.results.map((result) => ({
          type: "tool_result",
          tool_use_id: result.id,
          content: result.output,
          ...(result.isError ? { is_error: true } : {}),
        })),
      });
    }
  }
  return messages;
}

function claudeClient(connection: AiConnection, fetcher: AiFetch): AiClient {
  const base = "https://api.anthropic.com/v1";
  const headers = { "x-api-key": connection.apiKey, "anthropic-version": "2026-10-21" };
  return {
    async listModels() {
      const body = await getJson(fetcher, `${base}/models?limit=100`, headers);
      return ((body.data ?? []) as Json[]).map((model) => ({
        id: model.id,
        label: model.display_name ?? model.id,
      }));
    },
    async complete(request) {
      const response = await send(
        fetcher,
        `${base}/messages`,
        headers,
        {
          model: request.model,
          max_tokens: MAX_OUTPUT_TOKENS,
          system: request.system,
          messages: claudeMessages(request.turns),
          stream: true,
          ...(request.tools.length
            ? {
                tools: request.tools.map((tool) => ({
                  name: tool.name,
                  description: tool.description,
                  input_schema: tool.parameters,
                })),
              }
            : {}),
        },
        request.signal,
      );
      const text = collector(request);
      const blocks: Json[] = [];
      const partial = new Map<number, string>();
      let stopReason = "";
      for await (const event of readEvents(response, request.signal)) {
        if (event.type === "error") throw streamError(event);
        if (event.type === "content_block_start") {
          blocks[event.index] = { ...event.content_block };
          if (event.content_block?.type === "text") text.add(event.content_block.text);
        } else if (event.type === "content_block_delta") {
          const block = blocks[event.index];
          const delta = event.delta ?? {};
          if (!block) continue;
          if (delta.type === "text_delta") {
            block.text = (block.text ?? "") + delta.text;
            text.add(delta.text);
          } else if (delta.type === "input_json_delta") {
            partial.set(event.index, (partial.get(event.index) ?? "") + delta.partial_json);
          } else if (delta.type === "thinking_delta") {
            block.thinking = (block.thinking ?? "") + delta.thinking;
          } else if (delta.type === "signature_delta") {
            block.signature = delta.signature;
          }
        } else if (event.type === "content_block_stop") {
          const json = partial.get(event.index);
          if (json !== undefined && blocks[event.index]) blocks[event.index].input = parseArguments(json);
        } else if (event.type === "message_delta") {
          stopReason = event.delta?.stop_reason ?? stopReason;
        }
      }
      const raw = blocks.filter(Boolean);
      const toolCalls: ToolCall[] =
        stopReason === "tool_use"
          ? raw
              .filter((block) => block.type === "tool_use")
              .map((block) => ({ id: block.id, name: block.name, input: block.input ?? {} }))
          : [];
      return { text: text.text, toolCalls, raw };
    },
  };
}

// Gemini API

function geminiContents(turns: AiTurn[]): unknown[] {
  const contents: unknown[] = [];
  for (const turn of turns) {
    if (turn.role === "user") {
      contents.push({
        role: "user",
        parts: [
          { text: turn.text },
          ...(turn.image ? [{ inlineData: { mimeType: turn.image.mimeType, data: turn.image.base64 } }] : []),
        ],
      });
    } else if (turn.role === "assistant") {
      if (turn.raw?.length) contents.push({ role: "model", parts: turn.raw });
      else if (turn.text) contents.push({ role: "model", parts: [{ text: turn.text }] });
    } else {
      contents.push({
        role: "user",
        parts: turn.results.map((result) => {
          const output = parseArguments(result.output);
          return {
            functionResponse: {
              ...(result.id.startsWith("gemini_") ? {} : { id: result.id }),
              name: result.name,
              response: result.isError ? { error: output } : { result: output },
            },
          };
        }),
      });
    }
  }
  return contents;
}

function geminiClient(connection: AiConnection, fetcher: AiFetch): AiClient {
  const base = "https://generativelanguage.googleapis.com/v1beta";
  const headers = { "x-goog-api-key": connection.apiKey };
  return {
    async listModels() {
      const body = await getJson(fetcher, `${base}/models?pageSize=1000`, headers);
      return ((body.models ?? []) as Json[])
        .filter((model) => model.supportedGenerationMethods?.includes("generateContent"))
        .map((model) => ({
          id: String(model.name).replace(/^models\//, ""),
          label: model.displayName ?? model.name,
        }))
        .filter(
          (model) => model.id.startsWith("gemini") && !/(tts|image|embedding|audio|live)/.test(model.id),
        )
        .reverse();
    },
    async complete(request) {
      const response = await send(
        fetcher,
        `${base}/models/${encodeURIComponent(request.model)}:streamGenerateContent?alt=sse`,
        headers,
        {
          systemInstruction: { parts: [{ text: request.system }] },
          contents: geminiContents(request.turns),
          ...(request.tools.length
            ? {
                tools: [
                  {
                    functionDeclarations: request.tools.map((tool) => ({
                      name: tool.name,
                      description: tool.description,
                      parametersJsonSchema: tool.parameters,
                    })),
                  },
                ],
              }
            : {}),
        },
        request.signal,
      );
      const text = collector(request);
      const raw: Json[] = [];
      const toolCalls: ToolCall[] = [];
      for await (const event of readEvents(response, request.signal)) {
        if (event.error) throw streamError(event);
        if (event.promptFeedback?.blockReason) {
          throw new AiError("invalid", `The request was blocked: ${event.promptFeedback.blockReason}`);
        }
        for (const part of event.candidates?.[0]?.content?.parts ?? []) {
          raw.push(part);
          if (part.functionCall) {
            toolCalls.push({
              id: part.functionCall.id ?? `gemini_${toolCalls.length}`,
              name: part.functionCall.name,
              input: part.functionCall.args ?? {},
            });
          } else if (!part.thought) {
            text.add(part.text);
          }
        }
      }
      return { text: text.text, toolCalls, raw };
    },
  };
}

export function normalizeBaseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new AiError("invalid", "Enter a valid server address");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new AiError("invalid", "Enter a valid server address");
  }
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
}

export function createAiClient(connection: AiConnection, fetcher: AiFetch): AiClient {
  switch (connection.provider) {
    case "openai":
      return openAiClient(connection, fetcher);
    case "claude":
      return claudeClient(connection, fetcher);
    case "gemini":
      return geminiClient(connection, fetcher);
    case "openrouter":
      return chatCompletionsClient(connection, fetcher, "https://openrouter.ai/api/v1");
    case "custom":
      return chatCompletionsClient(connection, fetcher, normalizeBaseUrl(connection.baseUrl ?? ""));
  }
}
