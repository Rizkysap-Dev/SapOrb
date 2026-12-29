import type { ChatAction, ChatMessage } from "@saporb/contracts";
import {
  AiError,
  AssistantEngine,
  actionsFromError,
  addChatMessage,
  assistantCaller,
  confirmAssistantAction,
  createChat,
  getAssistantSettings,
  listChatMessages,
  undoChatAction,
  updateChatAction,
} from "@saporb/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { aiClient, type PickedImage } from "../../data/ai";
import { getActions, runtime } from "../../data/database";
import { useApp, useProfile } from "../../state/AppProvider";
import { chatTitle } from "./commands";

export interface LiveReply {
  text: string;
  actions: ChatAction[];
}

export function useChat() {
  const app = useApp();
  const profile = useProfile();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [live, setLive] = useState<LiveReply | null>(null);
  const [images, setImages] = useState<Record<string, string>>({});
  const [error, setError] = useState<{ code: AiError["code"] | "unknown"; detail: string } | null>(null);
  const controller = useRef<AbortController | null>(null);
  const current = useRef<string | null>(null);
  const busy = useRef(false);
  const context = useRef<string | undefined>(undefined);
  const lastPrompt = useRef<{ text: string; image?: PickedImage } | null>(null);
  const { run, revision } = app;

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision triggers reloads.
  useEffect(() => {
    if (!sessionId) {
      setMessages([]);
      return;
    }
    let active = true;
    run(listChatMessages, { sessionId }).then(
      (rows) => active && setMessages(rows),
      (cause) => console.error(cause),
    );
    return () => {
      active = false;
    };
  }, [sessionId, run, revision]);

  useEffect(() => () => controller.current?.abort(), []);

  const open = useCallback((id: string | null, about?: string) => {
    context.current = about;
    controller.current?.abort();
    current.current = id;
    setLive(null);
    setError(null);
    lastPrompt.current = null;
    setMessages([]);
    setSessionId(id);
  }, []);

  const respond = async (id: string, history: ChatMessage[], text: string, image?: PickedImage) => {
    const credentials = app.ai;
    if (!credentials?.model) return;
    const abort = new AbortController();
    controller.current = abort;
    setError(null);
    setLive({ text: "", actions: [] });
    try {
      const runner = await getActions();
      const settings = await runner.execute(getAssistantSettings, {});
      const engine = new AssistantEngine(
        runner,
        aiClient(credentials),
        credentials.model,
        profile,
        settings,
        runtime,
      );
      const result = await engine.run({
        history,
        text,
        context: context.current,
        image: image ? { mimeType: image.mimeType, base64: image.base64 } : undefined,
        signal: abort.signal,
        onText: (value) => current.current === id && setLive((reply) => reply && { ...reply, text: value }),
        onAction: (action) =>
          current.current === id &&
          setLive((reply) => reply && { ...reply, actions: [...reply.actions, action] }),
      });
      if (result.text || result.actions.length) {
        await run(addChatMessage, {
          sessionId: id,
          role: "assistant",
          content: result.text.slice(0, 100_000),
          model: credentials.model,
          actions: result.actions,
        });
      }
    } catch (cause) {
      const actions = actionsFromError(cause);
      if (actions.length) {
        await run(addChatMessage, {
          sessionId: id,
          role: "assistant",
          content: "",
          model: credentials.model,
          actions,
        });
      }
      if (current.current === id)
        setError({
          code: cause instanceof AiError ? cause.code : "unknown",
          detail: cause instanceof Error ? cause.message : String(cause),
        });
    } finally {
      const rows = await run(listChatMessages, { sessionId: id }).catch(() => null);
      if (rows && current.current === id) setMessages(rows);
      controller.current = null;
      setLive(null);
    }
  };

  const send = async (text: string, image?: PickedImage) => {
    const prompt = text.trim();
    if ((!prompt && !image) || busy.current || !app.ai?.model) return;
    busy.current = true;
    try {
      let id = sessionId;
      const history = id ? messages : [];
      if (!id) {
        id = (await run(createChat, { title: chatTitle(prompt) })).id;
        current.current = id;
        setSessionId(id);
      }
      const message = await run(addChatMessage, {
        sessionId: id,
        role: "user",
        content: prompt,
        hasImage: Boolean(image),
      });
      if (image) setImages((value) => ({ ...value, [message.id]: image.uri }));
      setMessages([...history, message]);
      lastPrompt.current = { text: prompt, image };
      await respond(id, history, prompt, image);
    } finally {
      busy.current = false;
    }
  };

  const retry = async () => {
    const prompt = lastPrompt.current;
    if (!sessionId || !prompt || busy.current) return;
    busy.current = true;
    const index = messages.findLastIndex((message) => message.role === "user");
    const history = messages.slice(0, Math.max(0, index));
    const after = messages.slice(index + 1);
    await respond(sessionId, [...history, ...after], prompt.text, prompt.image).finally(() => {
      busy.current = false;
    });
  };

  const decide = async (
    message: ChatMessage,
    action: ChatAction,
    decision: "confirm" | "cancel" | "undo",
  ) => {
    if (decision === "undo") {
      await run(undoChatAction, { messageId: message.id, actionId: action.id });
      return;
    }
    if (decision === "cancel") {
      await run(updateChatAction, { messageId: message.id, action: { ...action, status: "cancelled" } });
      return;
    }
    const runner = await getActions();
    const settings = await runner.execute(getAssistantSettings, {});
    const next = await confirmAssistantAction(runner, action, assistantCaller(profile, settings));
    await run(updateChatAction, { messageId: message.id, action: next });
  };

  return {
    sessionId,
    messages,
    live,
    images,
    error,
    open,
    send,
    retry,
    decide,
    stop: () => controller.current?.abort(),
  };
}
