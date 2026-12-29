import { beforeEach, describe, expect, test } from "bun:test";
import { type AiProviderId, assistantSettingsSchema, type Profile } from "@saporb/contracts";
import { createTestApp } from "../../test/helpers";
import {
  addChatMessage,
  completeOnboarding,
  createChat,
  deleteChat,
  deleteMemory,
  exportBackup,
  getAssistantSettings,
  listAccounts,
  listChatMessages,
  listChats,
  listEntries,
  listMemories,
  restoreBackup,
  saveMemory,
  setAssistantSettings,
  undoChatAction,
  updateWallet,
} from "../actions";
import { AssistantEngine, confirmAssistantAction } from "./engine";
import { createAiClient, normalizeBaseUrl } from "./providers";
import { assistantCaller } from "./tools";
import { type AiClient, AiError, type AiFetch, type AiRequest, type AiResponse } from "./types";

function sse(events: unknown[]): string {
  return events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
}

function fakeFetch(body: string, status = 200) {
  const requests: { url: string; headers: Record<string, string>; body: unknown }[] = [];
  const fetcher: AiFetch = async (url, init) => {
    requests.push({ url, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
    const bytes = new TextEncoder().encode(body);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
        controller.close();
      },
    });
    return new Response(stream, { status });
  };
  return { fetcher, requests };
}

const request = (onText?: (delta: string) => void): AiRequest => ({
  model: "m",
  system: "sys",
  turns: [{ role: "user", text: "hi", image: { mimeType: "image/jpeg", base64: "AAAA" } }],
  tools: [{ name: "t", description: "d", parameters: { type: "object", properties: {} } }],
  onText,
});

const streams: Record<Exclude<AiProviderId, "custom">, unknown[]> = {
  openai: [
    { type: "response.output_text.delta", delta: "Hel" },
    { type: "response.output_text.delta", delta: "lo" },
    {
      type: "response.output_item.done",
      item: { type: "function_call", call_id: "c1", name: "t", arguments: '{"a":1}' },
    },
  ],
  claude: [
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hello" } },
    { type: "content_block_stop", index: 0 },
    {
      type: "content_block_start",
      index: 1,
      content_block: { type: "tool_use", id: "c1", name: "t", input: {} },
    },
    { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"a":' } },
    { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "1}" } },
    { type: "content_block_stop", index: 1 },
    { type: "message_delta", delta: { stop_reason: "tool_use" } },
  ],
  gemini: [
    { candidates: [{ content: { parts: [{ text: "hidden", thought: true }, { text: "Hello" }] } }] },
    {
      candidates: [
        {
          content: {
            parts: [{ functionCall: { id: "c1", name: "t", args: { a: 1 } }, thoughtSignature: "sig" }],
          },
        },
      ],
    },
  ],
  openrouter: [
    { choices: [{ delta: { content: "Hello" } }] },
    {
      choices: [
        { delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "t", arguments: '{"a"' } }] } },
      ],
    },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: ":1}" } }] } }] },
  ],
};

describe("AI providers", () => {
  for (const [provider, events] of Object.entries(streams) as [AiProviderId, unknown[]][]) {
    test(`${provider} streams text and tool calls`, async () => {
      const { fetcher, requests } = fakeFetch(`${sse(events)}data: [DONE]\n\n`);
      const client = createAiClient({ provider, apiKey: "key" }, fetcher);
      let streamed = "";
      const response = await client.complete(request((delta) => (streamed += delta)));
      expect(streamed).toBe("Hello");
      expect(response.text).toBe("Hello");
      expect(response.toolCalls).toEqual([{ id: "c1", name: "t", input: { a: 1 } }]);
      expect(JSON.stringify(requests[0]?.body)).toContain("AAAA");

      await client.complete({
        ...request(),
        turns: [
          { role: "user", text: "hi" },
          { role: "assistant", text: response.text, toolCalls: response.toolCalls, raw: response.raw },
          { role: "tool", results: [{ id: "c1", name: "t", output: '{"ok":true}' }] },
        ],
      });
      expect(JSON.stringify(requests[1]?.body)).toContain("c1");
    });
  }

  test("maps errors", async () => {
    const { fetcher } = fakeFetch(JSON.stringify({ error: { message: "Bad key" } }), 401);
    await expect(
      createAiClient({ provider: "openai", apiKey: "x" }, fetcher).listModels(),
    ).rejects.toMatchObject({
      code: "auth",
    });
    expect(normalizeBaseUrl("http://localhost:11434/v1/")).toBe("http://localhost:11434/v1");
    expect(() => normalizeBaseUrl("ftp://x")).toThrow();
  });

  test("lists models", async () => {
    const { fetcher } = fakeFetch(
      JSON.stringify({
        models: [
          {
            name: "models/gemini-x",
            displayName: "Gemini X",
            supportedGenerationMethods: ["generateContent"],
          },
          { name: "models/embed", supportedGenerationMethods: ["embedContent"] },
        ],
      }),
    );
    expect(await createAiClient({ provider: "gemini", apiKey: "k" }, fetcher).listModels()).toEqual([
      { id: "gemini-x", label: "Gemini X" },
    ]);
  });
});

function scripted(steps: Partial<AiResponse>[]) {
  const seen: AiRequest[] = [];
  const client: AiClient = {
    listModels: async () => [],
    complete: async (req) => {
      seen.push({ ...req, turns: [...req.turns] });
      const step = steps.shift() ?? { text: "done" };
      if (step.text) req.onText?.(step.text);
      return { text: step.text ?? "", toolCalls: step.toolCalls ?? [], raw: [] };
    },
  };
  return { client, seen };
}

describe("assistant engine", () => {
  let app: Awaited<ReturnType<typeof createTestApp>>;
  let profile: Profile;
  let walletId: string;
  let counter = 0;
  const runtime = { now: () => 1_700_000_100_000, newId: () => `act-${++counter}` };
  const settings = assistantSettingsSchema.parse({});

  beforeEach(async () => {
    app = await createTestApp();
    profile = await app.runner.execute(completeOnboarding, {
      profile: { name: "Alex", language: "en", currency: "USD", timeZone: "UTC", modules: ["finance"] },
      wallets: [{ name: "Cash", type: "cash" }],
    });
    walletId = (await app.runner.execute(listAccounts, {}))[0]?.id as string;
  });

  const engine = (client: AiClient, overrides = {}) =>
    new AssistantEngine(app.runner, client, "m", profile, { ...settings, ...overrides }, runtime);

  test("runs actions and undoes them", async () => {
    const { client, seen } = scripted([
      {
        toolCalls: [
          {
            id: "1",
            name: "finance_record_entry",
            input: { kind: "expense", amount: 500, fromAccountId: walletId },
          },
        ],
      },
      { text: "Saved." },
    ]);
    const result = await engine(client).run({ history: [], text: "Coffee 5" });
    expect(result.text).toBe("Saved.");
    expect(result.actions[0]?.status).toBe("applied");
    expect(seen[0]?.system).toContain(walletId);
    expect(seen[1]?.turns.at(-1)?.role).toBe("tool");

    const chat = await app.runner.execute(createChat, { title: "Coffee" });
    const message = await app.runner.execute(addChatMessage, {
      sessionId: chat.id,
      role: "assistant",
      content: result.text,
      actions: result.actions,
    });
    const undone = await app.runner.execute(undoChatAction, {
      messageId: message.id,
      actionId: result.actions[0]?.id as string,
    });
    expect(undone.actions[0]?.status).toBe("undone");
    expect(await app.runner.execute(listEntries, {})).toHaveLength(0);
  });

  test("asks before destructive changes", async () => {
    const { client } = scripted([
      { toolCalls: [{ id: "1", name: "finance_archive_wallet", input: { id: walletId } }] },
    ]);
    const { actions } = await engine(client).run({ history: [], text: "Archive cash" });
    expect(actions[0]?.status).toBe("pending");
    expect(await app.runner.execute(listAccounts, {})).toHaveLength(1);
    const confirmed = await confirmAssistantAction(
      app.runner,
      actions[0] as never,
      assistantCaller(profile, settings),
    );
    expect(confirmed.status).toBe("applied");
    expect(await app.runner.execute(listAccounts, {})).toHaveLength(0);
  });

  test("refuses to undo after later edits", async () => {
    const { client } = scripted([
      { toolCalls: [{ id: "1", name: "finance_update_wallet", input: { id: walletId, name: "A" } }] },
    ]);
    const { actions } = await engine(client).run({ history: [], text: "rename" });
    await app.runner.execute(updateWallet, { id: walletId, name: "B" });
    const chat = await app.runner.execute(createChat, { title: "x" });
    const message = await app.runner.execute(addChatMessage, {
      sessionId: chat.id,
      role: "assistant",
      content: "",
      actions,
    });
    await expect(
      app.runner.execute(undoChatAction, { messageId: message.id, actionId: actions[0]?.id as string }),
    ).rejects.toThrow(/changed/);
  });

  test("respects permissions and reports tool errors", async () => {
    const { client, seen } = scripted([
      { toolCalls: [{ id: "1", name: "finance_create_wallet", input: { name: "X", type: "bank" } }] },
    ]);
    await engine(client, { permissions: { finance: "read" } }).run({ history: [], text: "x" });
    expect(seen[0]?.tools.some((tool) => tool.name === "finance_create_wallet")).toBe(false);
    const last = seen[1]?.turns.at(-1);
    expect(last?.role === "tool" && last.results[0]?.isError).toBe(true);
    expect(await app.runner.execute(listAccounts, {})).toHaveLength(1);
  });

  test("keeps partial text when stopped", async () => {
    const client: AiClient = {
      listModels: async () => [],
      complete: async (req) => {
        req.onText?.("Half");
        throw new AiError("aborted", "Stopped");
      },
    };
    expect(await engine(client).run({ history: [], text: "x" })).toMatchObject({
      text: "Half",
      stopped: true,
    });
  });

  test("remembers facts and adapts replies for voice", async () => {
    const { client, seen } = scripted([
      {
        toolCalls: [
          { id: "1", name: "memory_save_memory", input: { topic: "Coffee", content: "Oat latte" } },
        ],
      },
      { text: "Got it." },
    ]);
    const result = await engine(client).run({
      history: [],
      text: "Remember I drink oat lattes",
      voice: true,
    });
    expect(result.actions[0]?.status).toBe("applied");
    expect(seen[0]?.system).toContain("read aloud");

    const next = scripted([{ text: "Sure." }]);
    await engine(next.client, { permissions: { finance: "none" } }).run({ history: [], text: "Hi" });
    expect(next.seen[0]?.system).toContain("Oat latte");
    expect(next.seen[0]?.system).toContain("not given you access");
    expect(next.seen[0]?.system).not.toContain("read aloud");

    await expect(
      app.runner.execute(listMemories, {}, { caller: { actor: "agent", can: () => true } }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  test("stores and restores memories", async () => {
    const memory = await app.runner.execute(saveMemory, { topic: "Coffee", content: "Latte" });
    const updated = await app.runner.execute(saveMemory, { topic: "coffee", content: "Espresso" });
    expect(updated.id).toBe(memory.id);
    const backup = await app.runner.execute(exportBackup, {});
    await app.runner.execute(deleteMemory, { id: memory.id });
    expect(await app.runner.execute(listMemories, {})).toHaveLength(0);
    await app.runner.execute(restoreBackup, { backup });
    expect((await app.runner.execute(listMemories, {}))[0]?.content).toBe("Espresso");
  });

  test("stores chats and settings", async () => {
    const chat = await app.runner.execute(createChat, { title: "Plan" });
    await app.runner.execute(addChatMessage, { sessionId: chat.id, role: "user", content: "Hi" });
    const backup = await app.runner.execute(exportBackup, {});
    await app.runner.execute(deleteChat, { id: chat.id });
    expect(await app.runner.execute(listChats, {})).toHaveLength(0);
    expect(await app.runner.execute(listChatMessages, { sessionId: chat.id })).toHaveLength(0);
    await app.runner.execute(restoreBackup, { backup });
    expect(await app.runner.execute(listChatMessages, { sessionId: chat.id })).toHaveLength(1);

    expect((await app.runner.execute(getAssistantSettings, {})).permissions.finance).toBe("write");
    await app.runner.execute(setAssistantSettings, { confirmAll: true });
    expect((await app.runner.execute(getAssistantSettings, {})).confirmAll).toBe(true);
  });
});
