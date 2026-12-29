import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodePairing } from "@saporb/core";
import { renderANSI } from "uqr";
import { newToken } from "../src/tokens";

const root = join(import.meta.dir, "..");
const stateFile = join(root, ".saporb-deploy.json");

interface DeployState {
  adminToken: string;
  url?: string;
}

function wrangler(args: string[], capture = false): { ok: boolean; output: string } {
  const result = Bun.spawnSync(["bunx", "wrangler", ...args], {
    cwd: root,
    stdin: capture ? "ignore" : "inherit",
    stdout: capture ? "pipe" : "inherit",
    stderr: capture ? "pipe" : "inherit",
  });
  return { ok: result.exitCode === 0, output: result.stdout?.toString() ?? "" };
}

function save(state: DeployState) {
  writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const pairOnly = process.argv.includes("--pair");
const existing: DeployState | null = existsSync(stateFile)
  ? JSON.parse(readFileSync(stateFile, "utf8"))
  : null;
if (pairOnly && !existing?.url) fail("Deploy the sync server first with `bun run sync:deploy`.");
const state: DeployState = existing ?? { adminToken: newToken("saporb_admin") };

if (!pairOnly) {
  const whoami = wrangler(["whoami"], true);
  if (!whoami.ok || /not authenticated/i.test(whoami.output)) {
    if (!wrangler(["login"]).ok) fail("Cloudflare login failed.");
  }

  const dir = mkdtempSync(join(tmpdir(), "saporb-"));
  const secrets = join(dir, "secrets.json");
  const output = join(dir, "output.json");
  try {
    writeFileSync(secrets, JSON.stringify({ ADMIN_TOKEN: state.adminToken }), { mode: 0o600 });
    save(state);
    const result = Bun.spawnSync(["bunx", "wrangler", "deploy", "--secrets-file", secrets], {
      cwd: root,
      stdio: ["inherit", "inherit", "inherit"],
      env: { ...process.env, WRANGLER_OUTPUT_FILE_PATH: output },
    });
    if (result.exitCode !== 0) fail("Deployment failed.");
    const targets = readFileSync(output, "utf8")
      .split("\n")
      .filter(Boolean)
      .flatMap((line) => (JSON.parse(line) as { targets?: string[] }).targets ?? []);
    const url = targets.find((target) => target.startsWith("https://"));
    if (!url) fail("Could not find the deployed Worker URL.");
    state.url = url;
    save(state);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const url = state.url as string;
let code: string | null = null;
for (let attempt = 0; attempt < 10 && !code; attempt++) {
  try {
    const response = await fetch(`${url}/api/admin/pairing`, {
      method: "POST",
      headers: { Authorization: `Bearer ${state.adminToken}`, "Content-Type": "application/json" },
      body: "{}",
    });
    if (response.ok) code = ((await response.json()) as { code: string }).code;
  } catch {
    // A new workers.dev address can take a few seconds to resolve.
  }
  if (!code) await Bun.sleep(3000);
}
if (!code) fail(`Could not reach ${url}. Try again with \`bun run sync:pair\`.`);

const pairing = encodePairing({ url, code });
console.log(`\nSync server: ${url}`);
console.log(`MCP endpoint: ${url}/mcp\n`);
console.log("In SapOrb, open Settings > Sync and agents and scan this code. It expires in 10 minutes.\n");
console.log(renderANSI(pairing, { ecc: "M", border: 2 }));
console.log(`\nOr paste this pairing link:\n${pairing}\n`);
