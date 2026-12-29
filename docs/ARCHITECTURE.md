# Architecture

## Packages

| Package               | Responsibility                                                     |
| --------------------- | ------------------------------------------------------------------ |
| `@saporb/contracts`   | Zod schemas and types shared by every app.                         |
| `@saporb/core`        | Database schema, ledger logic, money handling, and shared actions. |
| `@saporb/mobile`      | Expo app for iOS and Android.                                      |
| `@saporb/sync-server` | Self-hosted sync and MCP server on Cloudflare Workers.             |

Shared packages must not import React Native, Expo, or Node.js APIs. Lint enforces this.

## Data flow

```text
Screen  ->  ActionRunner  ->  Action  ->  Drizzle ORM  ->  SqlDriver  ->  SQLite
```

Each platform provides a `SqlDriver`. The mobile app uses expo-sqlite with SQLCipher, and tests use an in-memory SQLite database.

## Actions

An action declares a name, a scope, an access level, and a Zod input schema. `ActionRunner` checks permissions, validates input, and runs writes inside a serialized transaction. Writes record changed entities in `change_log`, and an optional request ID makes them idempotent.

The in-app assistant, voice, and MCP all call the same actions. Actions marked `localOnly` are available only to the app, and actions marked `assistantOnly` are also available to the in-app assistant.

## Ledger

Every money movement is a `ledger_entries` row with a positive amount in minor units, an optional source account, and an optional destination account. An account balance is the sum of incoming entries minus outgoing entries. Liabilities carry negative balances, so net worth is the sum of all balances.

## Advanced finance

Vaults, savings goals, investments, and debts are accounts. `account_details` holds their extra settings and shares its ID with the account. Moving money between them and wallets is a transfer.

Investment cost basis is replayed from the ledger. Money moved in adds to it, money moved out removes a proportional share, and adjustments record changes in market value.

Recurring bills live in `bills`, and `bill_payments` links each paid occurrence to its expense. The cash flow forecast projects unpaid bills from their schedule. `finance.run_automation` runs due vault sweeps and auto-paid bills on the device, using stable entry IDs so two devices do not record the same one twice.

## Growth

Agenda items, weekly templates, learning subjects and modules, missions and steps, notes, and focus sessions are separate synced tables linked by ID. Dates are stored as `YYYY-MM-DD` and times as `HH:MM` in the user's time zone.

Completing work records an `xp_events` row. Level and streak are derived from those rows, and undoing a completion removes its XP.

`learning.create_learning_plan`, `goals.create_mission_plan`, and `planning.plan_week` create whole plans in one transaction. The AI planners in the app ask the model for a draft through `packages/core/src/ai/generate.ts` and save it with these actions after the user reviews it.

## Security and backup

The app lock stores a salted PBKDF2-SHA256 hash of the PIN in the secure store. After five failed attempts, each further failure doubles the waiting time.

A backup is a JSON document described by `backupSchema` in `@saporb/contracts`. It contains every user record, including deleted ones, and excludes secrets and device settings. Password-protected backups wrap that document with AES-256-GCM using a key derived with PBKDF2-SHA256. Restore validates the whole file and replaces all data in one transaction.

The mobile app derives keys with the local `saporb-kdf` native module and encrypts with expo-crypto. Other platforms can use the JavaScript `CryptoProvider` in `@saporb/core`.

The SapDevNexus importer converts finance records into the ledger and growth records into the growth tables. Data for features SapOrb does not have yet is kept in `legacy_imports` so later versions can migrate it.

## Sync and MCP

`apps/sync-server` keeps one copy of the user's data in a SQLite-backed Durable Object, which supports the interactive transactions that `ActionRunner` needs. Devices pair with a single-use code and receive their own token. `SyncClient` in `@saporb/core` pushes records listed in `change_log` and pulls records changed on the server.

The MCP endpoint at `/mcp` exposes every shared action that is neither `localOnly` nor `assistantOnly`. Agent tokens carry per-module permissions. Agent writes are recorded with their previous state so they can be undone. See [SYNC.md](SYNC.md) for setup.

## Assistant

`AssistantEngine` in `@saporb/core` runs every chat. It sends the conversation and the allowed shared actions to an `AiClient`, executes the tools the model calls, and streams the reply. Destructive or bulk changes wait for confirmation, and applied changes keep the data needed to undo them.

Each provider adapter in `packages/core/src/ai/providers.ts` implements `AiClient`. Chats are stored in `chat_sessions` and `chat_messages` and are included in backups and sync. Attached images are sent to the provider and are not stored.

Voice Studio in `apps/mobile/src/features/voice` uses the same chat flow. Speech recognition and speech output come from the device through expo-speech-recognition and expo-speech. A voice turn asks `AssistantEngine` for short spoken replies, and short commands such as "confirm" and "undo" act on the previous turn without another model request.

`memories` stores facts the user asked the assistant to remember. They are included in each assistant request, in backups, and in sync.

## Migrations

After changing `packages/core/src/db/schema.ts`, run `bun run db:generate` and commit the generated files.

## Mobile app

- `app/` contains Expo Router routes.
- `src/features/` contains screens grouped by feature.
- `src/theme/` and `src/ui/` contain the design system.
- `src/i18n/locales/` contains one JSON file per language.
- `src/data/` connects the app to SQLite and the secure store.

## Adding a language

1. Copy `apps/mobile/src/i18n/locales/en.json` to a new file and translate it.
2. Add the language code to `LANGUAGES` in `packages/contracts/src/profile.ts`.
3. Register the file in `apps/mobile/src/i18n/index.ts`.
