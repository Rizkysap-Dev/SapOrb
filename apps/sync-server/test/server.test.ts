import { beforeEach, describe, expect, test } from "bun:test";
import {
  completeOnboarding,
  createActionRunner,
  createCryptoProvider,
  createEncryption,
  createWallet,
  Database,
  encryptedCodec,
  exportBackup,
  getProfile,
  listAccounts,
  listEntries,
  listSubjects,
  pairDevice,
  plainCodec,
  recordEntry,
  restoreBackup,
  SyncApi,
  SyncClient,
  type SyncCodec,
  unlockEncryption,
  updateWallet,
} from "@saporb/core";
import { createMemoryDriver } from "../../../packages/core/test/helpers";
import { SyncServer } from "../src/server";

const BASE = "https://sync.example.com";
const ADMIN = "a".repeat(40);

let server: SyncServer;
let clock: number;
let ids: number;
const runtime = { now: () => ++clock, newId: () => `srv-${++ids}` };
const fetcher = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) =>
  server.fetch(new Request(url, { method: init.method, headers: init.headers, body: init.body }));

async function pairingCode(): Promise<string> {
  const response = await fetcher(`${BASE}/api/admin/pairing`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ADMIN}` },
    body: "{}",
  });
  return ((await response.json()) as { code: string }).code;
}

async function device(name: string, codec: SyncCodec = plainCodec) {
  const db = new Database(createMemoryDriver());
  await db.migrate();
  let local = 1_700_000_000_000;
  const app = { db, runner: createActionRunner(db, { now: () => ++local, newId: () => `dev-${++ids}` }) };
  await app.runner.execute(completeOnboarding, {
    profile: { name, language: "en", currency: "USD", timeZone: "UTC", modules: ["finance"] },
    wallets: [{ name: "Cash", type: "cash" }],
  });
  const { token } = await pairDevice({ url: BASE, code: await pairingCode() }, name, fetcher);
  const api = new SyncApi(BASE, token, fetcher);
  const client = new SyncClient(app.db, api, codec, runtime);
  const [wallet] = await app.runner.execute(listAccounts, {});
  return { ...app, api, client, walletId: wallet?.id as string, token };
}

async function mcp(token: string, method: string, params: object = {}) {
  const response = await fetcher(`${BASE}/mcp`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  // biome-ignore lint/suspicious/noExplicitAny: JSON-RPC responses vary by method.
  return (await response.json()) as { result?: any; error?: any };
}

async function tool(token: string, name: string, args: object = {}) {
  const { result } = await mcp(token, "tools/call", { name, arguments: args });
  return { error: Boolean(result.isError), value: JSON.parse(result.content[0].text) };
}

beforeEach(async () => {
  clock = 1_800_000_000_000;
  ids = 0;
  server = new SyncServer(new Database(createMemoryDriver()), ADMIN, runtime);
  await server.start();
});

describe("sync", () => {
  test("pairing codes work once and tokens are required", async () => {
    const code = await pairingCode();
    await pairDevice({ url: BASE, code }, "Phone", fetcher);
    await expect(pairDevice({ url: BASE, code }, "Phone", fetcher)).rejects.toMatchObject({
      code: "unauthorized",
    });
    await expect(new SyncApi(BASE, "nope", fetcher).status()).rejects.toMatchObject({ code: "unauthorized" });
  });

  test("moves changes between two devices", async () => {
    const phone = await device("Alex");
    await phone.client.upload(null);
    const tablet = await device("Other");
    await tablet.client.download();
    expect((await tablet.runner.execute(getProfile, {}))?.name).toBe("Alex");

    await phone.runner.execute(recordEntry, { kind: "income", amount: 500, toAccountId: phone.walletId });
    expect((await phone.client.sync()).pushed).toBe(1);
    expect((await tablet.client.sync()).pulled).toBe(1);
    expect((await tablet.runner.execute(listAccounts, {}))[0]?.balance).toBe(500);
    expect(await tablet.client.sync()).toEqual({ pushed: 0, pulled: 0, replaced: false });
  });

  test("keeps the newest edit", async () => {
    const phone = await device("Alex");
    await phone.client.upload(null);
    const tablet = await device("Other");
    await tablet.client.download();

    await phone.runner.execute(updateWallet, { id: phone.walletId, name: "Phone" });
    for (let i = 0; i < 50; i++)
      await tablet.runner.execute(updateWallet, { id: phone.walletId, name: "Tablet" });
    await tablet.client.sync();
    await phone.client.sync();
    expect((await phone.runner.execute(listAccounts, {}))[0]?.name).toBe("Tablet");
  });

  test("syncs more than one batch", async () => {
    const phone = await device("Alex");
    for (let i = 0; i < 250; i++) {
      await phone.runner.execute(recordEntry, { kind: "income", amount: 1, toAccountId: phone.walletId });
    }
    await phone.client.upload(null);
    const tablet = await device("Other");
    await tablet.client.download();
    expect((await tablet.runner.execute(listAccounts, {}))[0]?.balance).toBe(250);
    for (let i = 0; i < 220; i++) {
      await tablet.runner.execute(recordEntry, { kind: "income", amount: 1, toAccountId: phone.walletId });
    }
    expect((await tablet.client.sync()).pushed).toBe(220);
    expect((await phone.client.sync()).pulled).toBe(220);
  });

  test("a restored backup replaces data everywhere", async () => {
    const phone = await device("Alex");
    const backup = await phone.runner.execute(exportBackup, {});
    await phone.runner.execute(createWallet, { name: "Later", type: "bank" });
    await phone.client.upload(null);
    const tablet = await device("Other");
    await tablet.client.download();

    await phone.runner.execute(restoreBackup, { backup });
    await phone.client.sync();
    expect((await tablet.client.sync()).replaced).toBe(true);
    expect(await tablet.runner.execute(listAccounts, {})).toHaveLength(1);
  });

  test("end-to-end encryption hides data and disables agents", async () => {
    const crypto = createCryptoProvider((n) => globalThis.crypto.getRandomValues(new Uint8Array(n)));
    const { info, key } = await createEncryption(crypto, "long passphrase", 10_000);
    const phone = await device("Alex", encryptedCodec(crypto, key));
    await phone.client.upload(info);
    await expect(phone.api.createAgent({ name: "Bot", permissions: {} })).rejects.toThrow(/encryption/);

    const raw = await phone.api.sync({ protocol: 1, epoch: null, cursor: 0, changes: [] });
    expect(JSON.stringify(raw)).not.toContain("Alex");

    await expect(unlockEncryption(crypto, info, "wrong passphrase")).rejects.toMatchObject({
      code: "wrong_passphrase",
    });
    const tablet = await device(
      "Other",
      encryptedCodec(crypto, await unlockEncryption(crypto, info, "long passphrase")),
    );
    await tablet.client.download();
    expect((await tablet.runner.execute(getProfile, {}))?.name).toBe("Alex");
  });
});

describe("agents", () => {
  test("limits tools to granted permissions", async () => {
    const phone = await device("Alex");
    await phone.client.upload(null);
    const { token } = await phone.api.createAgent({ name: "Reader", permissions: { finance: "read" } });

    const init = await mcp(token, "initialize", { protocolVersion: "2025-06-18" });
    expect(init.result.protocolVersion).toBe("2025-06-18");
    const names = (await mcp(token, "tools/list")).result.tools.map((item: { name: string }) => item.name);
    expect(names).toContain("finance_list_accounts");
    expect(names).not.toContain("finance_record_entry");
    expect(names).not.toContain("backup_export");
    expect((await mcp(token, "tools/call", { name: "finance_record_entry" })).error.code).toBe(-32602);

    const context = await tool(token, "get_context");
    expect(context.value).toMatchObject({ currency: "USD", currencyDigits: 2 });
    expect(context.value.accounts).toHaveLength(1);

    expect((await mcp(phone.token, "tools/list")).error.code).toBe("unauthorized");
  });

  test("applies, deduplicates, and undoes writes", async () => {
    const phone = await device("Alex");
    await phone.client.upload(null);
    const { agent, token } = await phone.api.createAgent({ name: "Bot", permissions: { finance: "write" } });

    const args = { kind: "expense", amount: 300, fromAccountId: phone.walletId, requestId: "r1" };
    const first = await tool(token, "finance_record_entry", args);
    const second = await tool(token, "finance_record_entry", args);
    expect(first.error).toBe(false);
    expect(second.value.id).toBe(first.value.id);

    await phone.client.sync();
    expect(await phone.runner.execute(listEntries, {})).toHaveLength(1);

    const [activity] = await phone.api.activity();
    expect(activity).toMatchObject({ agentName: "Bot", status: "applied" });
    expect((await phone.api.resolveActivity(activity?.id as string, "undo")).status).toBe("undone");
    await phone.client.sync();
    expect(await phone.runner.execute(listEntries, {})).toHaveLength(0);

    await tool(token, "finance_update_wallet", { id: phone.walletId, name: "Renamed" });
    const [rename] = await phone.api.activity();
    await phone.api.resolveActivity(rename?.id as string, "undo");
    await phone.client.sync();
    expect((await phone.runner.execute(listAccounts, {}))[0]).toMatchObject({
      name: "Cash",
      archived: false,
    });

    await phone.api.revokeAgent(agent.id);
    expect((await mcp(token, "ping")).error.code).toBe("unauthorized");
  });

  test("holds changes for approval", async () => {
    const phone = await device("Alex");
    await phone.client.upload(null);
    const { token } = await phone.api.createAgent({
      name: "Careful",
      permissions: { finance: "write" },
      requireApproval: true,
    });
    const pending = await tool(token, "finance_create_wallet", { name: "Bank", type: "bank" });
    expect(pending.value.status).toBe("pending_approval");
    expect((await phone.api.status()).pendingApprovals).toBe(1);

    const approved = await phone.api.resolveActivity(pending.value.activityId, "approve");
    expect(approved.status).toBe("applied");
    await phone.client.sync();
    expect(await phone.runner.execute(listAccounts, {})).toHaveLength(2);

    const other = await tool(token, "finance_create_wallet", { name: "Nope", type: "bank" });
    expect((await phone.api.resolveActivity(other.value.activityId, "reject")).status).toBe("rejected");
  });

  test("creates and undoes growth plans", async () => {
    const phone = await device("Alex");
    await phone.client.upload(null);
    const { token } = await phone.api.createAgent({ name: "Tutor", permissions: { learning: "write" } });
    const names = (await mcp(token, "tools/list")).result.tools.map((item: { name: string }) => item.name);
    expect(names).toContain("learning_create_learning_plan");
    expect(names).not.toContain("notes_list_notes");
    expect(names).not.toContain("growth_progress");

    const plan = await tool(token, "learning_create_learning_plan", {
      name: "Rust",
      modules: [{ title: "Basics" }, { title: "Ownership" }],
    });
    expect(plan.error).toBe(false);
    await phone.client.sync();
    expect((await phone.runner.execute(listSubjects, {}))[0]?.modules).toHaveLength(2);

    const [activity] = await phone.api.activity();
    await phone.api.resolveActivity(activity?.id as string, "undo");
    await phone.client.sync();
    expect(await phone.runner.execute(listSubjects, {})).toEqual([]);
  });
});
