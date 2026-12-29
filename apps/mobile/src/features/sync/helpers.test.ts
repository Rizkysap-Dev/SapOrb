import { describe, expect, test } from "bun:test";
import { actions, encodePairing, normalizeServerUrl, parsePairing } from "@saporb/core";
import en from "../../i18n/locales/en.json";
import { actionLabel, describeActivity, mcpConfig } from "./helpers";

describe("sync helpers", () => {
  test("round-trips pairing links", () => {
    const pairing = { url: "https://saporb-sync.example.workers.dev", code: "pair_0123456789abcdef" };
    expect(parsePairing(encodePairing(pairing))).toEqual(pairing);
    expect(() => parsePairing("hello")).toThrow();
    expect(() => normalizeServerUrl("http://example.com")).toThrow();
  });

  test("builds MCP configuration", () => {
    expect(JSON.parse(mcpConfig("https://a.dev", "t")).mcpServers.saporb).toEqual({
      type: "http",
      url: "https://a.dev/mcp",
      headers: { Authorization: "Bearer t" },
    });
  });

  test("describes agent activity", () => {
    expect(actionLabel("finance.record_entry")).toBe("Record entry");
    expect(
      describeActivity(
        { input: { amount: 5, fromAccountId: "a", merchant: "Cafe" } },
        (id) => (id === "a" ? "Cash" : undefined),
        (amount) => `$${amount}`,
      ),
    ).toBe("Cafe • $5 • Cash");
  });

  test("translates every agent write action", () => {
    for (const action of actions) {
      if (action.localOnly || action.access !== "write" || action.scope === "profile") continue;
      expect(Object.keys(en.sync.actions)).toContain(action.name.split(".")[1] as string);
    }
  });
});
