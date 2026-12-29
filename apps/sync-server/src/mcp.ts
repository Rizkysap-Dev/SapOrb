import type { Agent } from "@saporb/contracts";
import {
  ActionError,
  type ActionRunner,
  type AnyAction,
  actionSchema,
  actionToolName,
  currencyDigits,
  dateKey,
  getProfile,
  listAccounts,
  listCategories,
} from "@saporb/core";
import { type AgentService, callerFor } from "./agents";
import { json } from "./http";

const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const CONTEXT_TOOL = "get_context";

const INSTRUCTIONS = [
  "SapOrb is the user's personal app. Call get_context first to learn the user's language, currency, time zone, accounts, and categories.",
  "Money amounts are integers in the currency's minor units. Use currencyDigits from get_context: with 2 digits, 1250 means 12.50.",
  "Timestamps are milliseconds since the Unix epoch.",
  "Planning dates use YYYY-MM-DD and times use HH:MM in the user's time zone. get_context returns today's date.",
  "Use learning_create_learning_plan, goals_create_mission_plan, and planning_plan_week to create whole plans in one step.",
  "Refer to accounts and categories by their IDs.",
  "Pass a unique requestId with writes so a retry is applied only once.",
  "Some agents need the user's approval. A pending_approval status means the change has not been applied yet.",
].join("\n");

export const toolName = actionToolName;

interface RpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const result = (id: RpcRequest["id"], value: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result: value });
const failure = (id: RpcRequest["id"], code: number, message: string) => ({
  jsonrpc: "2.0",
  id: id ?? null,
  error: { code, message },
});

function inputSchema(action: AnyAction): Record<string, unknown> {
  const schema = actionSchema(action);
  if (action.access !== "write") return schema;
  return {
    ...schema,
    properties: {
      ...(schema.properties as object),
      requestId: {
        type: "string",
        minLength: 1,
        maxLength: 100,
        description: "Optional unique ID. Repeating a call with the same ID applies it once.",
      },
    },
  };
}

function toolResult(value: unknown, isError = false) {
  return {
    content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

export class McpServer {
  private readonly tools: Map<string, AnyAction>;

  constructor(
    private readonly runner: ActionRunner,
    private readonly agents: AgentService,
  ) {
    this.tools = new Map(
      runner
        .list()
        .filter((action) => !action.localOnly && !action.assistantOnly)
        .map((action) => [toolName(action), action]),
    );
  }

  private allowed(agent: Agent, action: AnyAction): boolean {
    return callerFor(agent).can?.(action.scope, action.access) ?? false;
  }

  private listTools(agent: Agent) {
    const tools: unknown[] = [
      {
        name: CONTEXT_TOOL,
        description:
          "Get the user's language, currency, time zone, enabled modules, accounts, and categories.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
      },
    ];
    for (const [name, action] of this.tools) {
      if (!this.allowed(agent, action)) continue;
      tools.push({
        name,
        description: action.description,
        inputSchema: inputSchema(action),
        annotations: {
          readOnlyHint: action.access === "read",
          destructiveHint: /delete|archive/.test(action.name),
        },
      });
    }
    return tools;
  }

  private async context(agent: Agent) {
    const caller = callerFor(agent);
    const profile = await this.runner.execute(getProfile, {}, { caller });
    if (!profile) throw new ActionError("not_found", "No data has been synced yet");
    const finance = caller.can?.("finance", "read");
    return {
      name: profile.name,
      language: profile.language,
      currency: profile.currency,
      currencyDigits: currencyDigits(profile.currency),
      timeZone: profile.timeZone,
      today: dateKey(Date.now(), profile.timeZone),
      modules: profile.modules,
      permissions: agent.permissions,
      requireApproval: agent.requireApproval,
      ...(finance
        ? {
            accounts: await this.runner.execute(listAccounts, {}, { caller }),
            categories: await this.runner.execute(listCategories, {}, { caller }),
          }
        : {}),
    };
  }

  private async call(agent: Agent, params: Record<string, unknown>) {
    const name = typeof params.name === "string" ? params.name : "";
    const args =
      params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
        ? { ...(params.arguments as Record<string, unknown>) }
        : {};
    if (name === CONTEXT_TOOL) return this.guard(() => this.context(agent));
    const action = this.tools.get(name);
    if (!action || !this.allowed(agent, action)) return null;
    let requestId: string | undefined;
    if (action.access === "write" && args.requestId !== undefined) {
      if (typeof args.requestId !== "string" || !args.requestId || args.requestId.length > 100) {
        return toolResult({ error: "invalid_input", message: "requestId must be a short string" }, true);
      }
      requestId = args.requestId;
      delete args.requestId;
    }
    return this.guard(() => this.agents.run(agent, action, args, requestId));
  }

  private async guard(task: () => Promise<unknown>) {
    try {
      return toolResult(await task());
    } catch (error) {
      if (error instanceof ActionError)
        return toolResult({ error: error.code, message: error.message }, true);
      console.error(error);
      return toolResult({ error: "internal", message: "The action failed" }, true);
    }
  }

  private async dispatch(agent: Agent, request: RpcRequest) {
    if (request && typeof request === "object" && request.method === undefined && request.id !== undefined) {
      return null;
    }
    if (!request || typeof request !== "object" || typeof request.method !== "string") {
      return failure(null, -32600, "Invalid request");
    }
    if (request.id === undefined) return null;
    const params = request.params ?? {};
    switch (request.method) {
      case "initialize": {
        const requested = String(params.protocolVersion ?? "");
        return result(request.id, {
          protocolVersion: PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "saporb", version: "0.1.0" },
          instructions: INSTRUCTIONS,
        });
      }
      case "ping":
        return result(request.id, {});
      case "tools/list":
        return result(request.id, { tools: this.listTools(agent) });
      case "tools/call": {
        const output = await this.call(agent, params);
        return output
          ? result(request.id, output)
          : failure(request.id, -32602, "Unknown or unavailable tool");
      }
      default:
        return failure(request.id, -32601, `Method not found: ${request.method}`);
    }
  }

  async handle(agent: Agent, body: unknown): Promise<Response> {
    if (Array.isArray(body)) {
      const out = [];
      for (const item of body) {
        const response = await this.dispatch(agent, item as RpcRequest);
        if (response) out.push(response);
      }
      return out.length ? json(out) : new Response(null, { status: 202 });
    }
    const response = await this.dispatch(agent, body as RpcRequest);
    return response ? json(response) : new Response(null, { status: 202 });
  }
}
