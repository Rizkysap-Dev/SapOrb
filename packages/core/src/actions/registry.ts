import type { AppModule } from "@saporb/contracts";
import { eq } from "drizzle-orm";
import type { z } from "zod";
import type { Database, Orm, Transaction } from "../db/database";
import { actionLog, changeLog } from "../db/schema";

export type ActionScope = AppModule | "profile";
export type Access = "read" | "write";

export interface Runtime {
  now(): number;
  newId(): string;
}

export interface ReadContext extends Runtime {
  db: Orm;
}

export interface WriteContext extends Runtime {
  tx: Transaction;
  /** Records that an entity changed so it can be synced. */
  track(entity: string, entityId: string): Promise<void>;
}

interface ActionBase<I extends z.ZodType> {
  name: string;
  description: string;
  scope: ActionScope;
  input: I;
  /** Only available to the app on this device. */
  localOnly?: boolean;
  /** Available to the app and its assistant, but not to external agents. */
  assistantOnly?: boolean;
}

export interface ReadAction<I extends z.ZodType = z.ZodType, O = unknown> extends ActionBase<I> {
  access: "read";
  run(ctx: ReadContext, input: z.output<I>): Promise<O>;
}

export interface WriteAction<I extends z.ZodType = z.ZodType, O = unknown> extends ActionBase<I> {
  access: "write";
  run(ctx: WriteContext, input: z.output<I>): Promise<O>;
}

// biome-ignore lint/suspicious/noExplicitAny: the registry stores actions with different input and output types.
export type AnyAction = ReadAction<any, any> | WriteAction<any, any>;

export const defineRead = <I extends z.ZodType, O>(
  action: Omit<ReadAction<I, O>, "access">,
): ReadAction<I, O> => ({
  ...action,
  access: "read",
});

export const defineWrite = <I extends z.ZodType, O>(
  action: Omit<WriteAction<I, O>, "access">,
): WriteAction<I, O> => ({ ...action, access: "write" });

export class ActionError extends Error {
  constructor(
    readonly code: "invalid_input" | "not_found" | "conflict" | "forbidden" | "unknown_action",
    message: string,
  ) {
    super(message);
    this.name = "ActionError";
  }
}

export interface Caller {
  actor: string;
  /** Omit to allow every action. */
  can?: (scope: ActionScope, access: Access) => boolean;
  assistant?: boolean;
}

export interface ExecuteOptions {
  caller?: Caller;
  /** Repeating a write with the same request ID returns the first result. */
  requestId?: string;
  /** Runs inside the write's transaction before and after the action. */
  hooks?: {
    before?(tx: Transaction): Promise<void>;
    after?(tx: Transaction, changes: { entity: string; entityId: string }[], result: unknown): Promise<void>;
  };
}

export type ActionInput<A extends AnyAction> = z.input<A["input"]>;
export type ActionOutput<A extends AnyAction> = Awaited<ReturnType<A["run"]>>;

export class ActionRunner {
  private readonly actions = new Map<string, AnyAction>();

  constructor(
    private readonly db: Database,
    private readonly runtime: Runtime,
    actions: readonly AnyAction[],
  ) {
    for (const action of actions) {
      if (this.actions.has(action.name)) throw new Error(`Duplicate action: ${action.name}`);
      this.actions.set(action.name, action);
    }
  }

  list(): AnyAction[] {
    return [...this.actions.values()];
  }

  async execute<A extends AnyAction>(
    action: A,
    input: ActionInput<A>,
    options: ExecuteOptions = {},
  ): Promise<ActionOutput<A>> {
    const caller = options.caller ?? { actor: "user" };
    const allowed = action.assistantOnly
      ? caller.assistant === true
      : !action.localOnly && (caller.can?.(action.scope, action.access) ?? true);
    if (caller.can && !allowed) {
      throw new ActionError("forbidden", `${caller.actor} may not run ${action.name}`);
    }
    const parsed = action.input.safeParse(input);
    if (!parsed.success) throw new ActionError("invalid_input", parsed.error.message);

    const runtime: Runtime = { now: () => this.runtime.now(), newId: () => this.runtime.newId() };

    if (action.access === "read") {
      return this.db.read((db) => action.run({ ...runtime, db }, parsed.data));
    }

    return this.db.transaction(async (tx) => {
      if (options.requestId) {
        const previous = await tx
          .select()
          .from(actionLog)
          .where(eq(actionLog.requestId, options.requestId))
          .get();
        if (previous) {
          if (previous.action !== action.name) {
            throw new ActionError("conflict", "This request ID was used for another action");
          }
          return previous.result as ActionOutput<A>;
        }
      }
      const changes: { entity: string; entityId: string }[] = [];
      const ctx: WriteContext = {
        ...runtime,
        tx,
        track: async (entity, entityId) => {
          changes.push({ entity, entityId });
          await tx.insert(changeLog).values({ entity, entityId, changedAt: runtime.now() });
        },
      };
      await options.hooks?.before?.(tx);
      const result = await action.run(ctx, parsed.data);
      await options.hooks?.after?.(tx, changes, result);
      if (options.requestId) {
        await tx.insert(actionLog).values({
          requestId: options.requestId,
          action: action.name,
          actor: caller.actor,
          result: result ?? null,
          executedAt: runtime.now(),
        });
      }
      return result;
    });
  }

  executeByName(name: string, input: unknown, options?: ExecuteOptions): Promise<unknown> {
    const action = this.actions.get(name);
    if (!action) return Promise.reject(new ActionError("unknown_action", `Unknown action: ${name}`));
    return this.execute(action, input, options);
  }
}
