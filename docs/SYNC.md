# Sync and MCP

The optional sync server runs in your own Cloudflare account. It keeps your devices in sync and lets AI agents use SapOrb through MCP.

## Deploy

```bash
bun install
bun run sync:deploy
```

The command signs in to Cloudflare if needed, deploys the server, and prints a QR code. In SapOrb, open **Settings > Sync and agents** and scan it. The code works once and expires after 10 minutes. Run `bun run sync:pair` to get a new one.

The admin token is saved in `apps/sync-server/.saporb-deploy.json`. Keep that file private.

After updating SapOrb, run `bun run sync:deploy` again so the server understands new kinds of data.

## Choose a mode

- **Sync + agents:** the server stores readable data, so agents you approve can use it.
- **End-to-end encrypted:** records are encrypted on your devices with a passphrase. Agents are unavailable.

## Connect an agent

Open **Settings > Sync and agents > Add agent**, choose read or write access for each module, and copy the MCP configuration. Each agent gets its own token, which you can revoke at any time.

Turn on **Ask before changes** to review an agent's changes before they apply. Applied changes appear under **Agent activity** and can be undone.

Agents can create whole plans in one step with `learning_create_learning_plan`, `goals_create_mission_plan`, and `planning_plan_week`. Planning dates use `YYYY-MM-DD` and times use `HH:MM` in your time zone.

For clients that only support stdio, use the bridge:

```json
{
  "mcpServers": {
    "saporb": {
      "command": "node",
      "args": ["/path/to/SapOrb/apps/sync-server/bridge/stdio.mjs"],
      "env": {
        "SAPORB_MCP_URL": "https://saporb-sync.<your-subdomain>.workers.dev/mcp",
        "SAPORB_AGENT_TOKEN": "<agent token>"
      }
    }
  }
}
```

## How sync works

Devices send the records they changed and receive records changed elsewhere. When the same record changed in two places, the most recent edit wins. Restoring a backup on one device replaces the data on the server and on every other device.

## Local development

```bash
cd apps/sync-server
echo "ADMIN_TOKEN=$(openssl rand -hex 32)" > .dev.vars
bun run dev
```
