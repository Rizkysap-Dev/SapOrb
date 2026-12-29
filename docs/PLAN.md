# SapOrb Project Plan

This document records the decisions agreed for SapOrb and the order in which the project will be built.

## 1. Product

SapOrb is an open-source, local-first personal app for iOS and Android. It brings personal finance, daily planning, learning, goals, notes, and an AI assistant into one place.

- **Distribution:** GitHub only. Users build the app themselves or install the Android APK from GitHub Releases. SapOrb is not published on the App Store or Google Play.
- **Ownership:** Every user runs their own copy. There is no central SapOrb server and no SapOrb account.
- **Audience:** International. English and Indonesian ship first, and contributors can add more languages.
- **Design:** The visual design and logo are carried over from the original iOS prototype. SF Symbols are replaced with Lucide icons, and Android uses an adaptive icon.
- **Assistant:** The built-in assistant is called Sap by default, and users can rename it.
- **License:** Apache-2.0.

## 2. Technology

| Area                         | Choice                                  |
| ---------------------------- | --------------------------------------- |
| Mobile app                   | Expo SDK 58, React Native, TypeScript   |
| Navigation                   | Expo Router                             |
| Local database               | SQLite with Drizzle ORM                 |
| Validation                   | Zod                                     |
| Tooling                      | Bun and Biome                           |
| Motion and graphics          | Reanimated and React Native SVG         |
| Icons                        | Lucide                                  |
| Translations                 | i18next with one JSON file per language |
| Optional sync and MCP server | Cloudflare Workers with Durable Objects |

### Repository layout

```text
apps/
  mobile/        iOS and Android app
  sync-server/   optional self-hosted sync and MCP server
packages/
  contracts/     shared schemas and data formats
  core/          domain logic, ledger, and shared actions
docs/            project documentation
.github/         CI, templates, and release automation
```

`packages/contracts` and `packages/core` must stay platform-independent so the mobile app and the sync server can share them.

## 3. Data and storage

### Storage modes

Data is always stored in SQLite on the device. Users can optionally add storage they own:

1. **Local only:** everything stays on the device.
2. **Local with backup:** encrypted backups are written to storage the user chooses.
3. **Local with sync:** changes sync both ways with a self-hosted server.

### Data rules

- All application data lives in SQLite. Secrets live in the platform secure store.
- Every synced record has `id`, `created_at`, `updated_at`, and `deleted_at`.
- Relations use IDs, never display names.
- Money is stored as an integer number of minor units.
- Stored enum values are language-neutral keys. Labels are translated in the UI.
- One currency per user at launch. The currency column exists from the start so multi-currency support can follow.
- The local database is encrypted by default, with its key kept in the secure store.
- Attachments are stored as files, and the database keeps their references.
- All writes go through shared actions and run inside database transactions.

### Finance ledger

Wallets, vaults, savings goals, investments, and debts are accounts. Every movement of money is a ledger entry between accounts, and balances are derived from those entries. Editing or deleting an entry updates both sides.

- Credit card balances reduce net worth.
- Borrowing and repaying debt are transfers, so they do not distort income and expense reports.
- Accounts with history are archived instead of deleted.
- The monthly, yearly, and permanent vault cascade is the default and can be changed or turned off.
- Investments keep a history of market value updates.

### Backup and migration

- A backup is a single versioned file containing all data and attachments. Secrets are excluded.
- Backups can be protected with a password.
- CSV export is available for transactions.
- An importer will bring data over from the original iOS prototype.

## 4. User experience

Onboarding asks for:

1. Language and currency, defaulting to the device settings.
2. Name and optional profile photo.
3. Modules to enable.
4. A first wallet. Only a cash wallet is created automatically.
5. Storage mode.
6. An optional AI API key.

A demo mode with sample data will be available. Categories, wallets, and news sources are customizable.

## 5. AI

- Users bring their own API key. Supported providers are Gemini, OpenAI, Claude, OpenRouter, and any OpenAI-compatible endpoint.
- Model lists come from the provider or are entered by the user.
- Core features work without AI.
- Users choose which modules the assistant may read.
- Responses stream, and every chat surface uses the same chat engine.
- Destructive or bulk actions ask for confirmation, and actions can be undone.

## 6. Shared actions and MCP

Every capability is defined once in `packages/core` and exposed to the in-app chat, voice, and MCP.

- The self-hosted server provides both sync and MCP.
- Composite actions such as `create_learning_plan`, `create_mission_plan`, and `plan_week` apply atomically.
- Agents can read the user's context: language, currency, time zone, wallets, and categories.
- Setup uses a one-command deploy, QR pairing for the phone, and copyable MCP configuration.
- Each agent gets its own revocable token with module-level read or write permissions.
- Agent changes are logged and can be undone. An optional approval inbox can hold changes for review.
- Writes are idempotent, so retries do not create duplicates.
- Tokens are accepted only in request headers.

## 7. Security and privacy

- App lock with a hashed PIN, attempt limiting, and biometrics.
- API keys are stored in the secure store and never included in backups.
- No telemetry or analytics.
- End-to-end encryption is an option for sync. MCP requires the server to read data, so users choose one of the two.

## 8. Improvements over the prototype

- Consistent ledger balances and ID-based relations.
- Decimal-aware money input and locale-aware formatting.
- Recurring bills on any day of the month, with weekly and yearly schedules.
- Cash flow forecasts that include upcoming bills.
- Focus sessions linked to learning subjects or missions.
- Translated notifications, visible save errors, and better loading performance.
- Automated tests for domain logic, actions, backup, and sync.

## 9. Engineering workflow

All repository content is written in English. See [CONTRIBUTING.md](../CONTRIBUTING.md) for the branch, commit, pull request, and release rules.

## 10. Roadmap

| Phase                  | Scope                                                                         |
| ---------------------- | ----------------------------------------------------------------------------- |
| 1. Foundation          | Repository, design system, translations, database, onboarding, shared actions |
| 2. Core finance        | Wallets, transactions, budgets, and Home                                      |
| 3. Security and backup | App lock, backup and restore, prototype import                                |
| 4. Sync and MCP        | Self-hosted server, sync engine, and finance MCP actions                      |
| 5. Assistant           | Chat, receipt scanning, and text-based actions                                |
| 6. Growth              | Agenda, learning, missions, notes, focus, and their MCP actions               |
| 7. Advanced finance    | Vaults, goals, investments, debts, bills, and their MCP actions               |
| 8. Voice               | Voice Studio on top of the shared actions                                     |
| 9. Public release      | Documentation, APK release, and demo                                          |

News and additional storage connectors follow after the first public release.
