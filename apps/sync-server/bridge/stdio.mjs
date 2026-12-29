#!/usr/bin/env node
// Connects a stdio-only MCP client to the SapOrb sync server.
// Usage: SAPORB_MCP_URL=https://<server>/mcp SAPORB_AGENT_TOKEN=<token> node stdio.mjs
import { createInterface } from "node:readline";

const url = process.env.SAPORB_MCP_URL?.trim();
const token = process.env.SAPORB_AGENT_TOKEN?.trim();
if (!url || !token) {
  process.stderr.write("Set SAPORB_MCP_URL and SAPORB_AGENT_TOKEN.\n");
  process.exit(1);
}

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

async function forward(line) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    return;
  }
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${token}`,
      },
      body: line,
    });
    if (response.status === 202) return;
    const body = await response.json().catch(() => null);
    if (body?.jsonrpc || Array.isArray(body)) {
      send(body);
      return;
    }
    throw new Error(body?.error?.message ?? `Server responded with ${response.status}`);
  } catch (error) {
    if (message.id !== undefined) {
      send({
        jsonrpc: "2.0",
        id: message.id,
        error: { code: -32603, message: String(error.message ?? error) },
      });
    }
  }
}

let queue = Promise.resolve();
createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY }).on("line", (line) => {
  if (line.trim()) queue = queue.then(() => forward(line));
});
