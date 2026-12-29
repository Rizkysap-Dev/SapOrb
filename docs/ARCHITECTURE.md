# Architecture

## Packages

| Package             | Responsibility                                                     |
| ------------------- | ------------------------------------------------------------------ |
| `@saporb/contracts` | Zod schemas and types shared by every app.                         |
| `@saporb/core`      | Database schema, ledger logic, money handling, and shared actions. |
| `@saporb/mobile`    | Expo app for iOS and Android.                                      |

Shared packages must not import React Native, Expo, or Node.js APIs. Lint enforces this.

## Data flow

```text
Screen  ->  ActionRunner  ->  Action  ->  Drizzle ORM  ->  SqlDriver  ->  SQLite
```

Each platform provides a `SqlDriver`. The mobile app uses expo-sqlite with SQLCipher, and tests use an in-memory SQLite database.

## Actions

An action declares a name, a scope, an access level, and a Zod input schema. `ActionRunner` checks permissions, validates input, and runs writes inside a serialized transaction. Writes record changed entities in `change_log`, and an optional request ID makes them idempotent.

The in-app assistant, voice, and MCP will all call the same actions.

## Ledger

Every money movement is a `ledger_entries` row with a positive amount in minor units, an optional source account, and an optional destination account. An account balance is the sum of incoming entries minus outgoing entries. Liabilities carry negative balances, so net worth is the sum of all balances.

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
