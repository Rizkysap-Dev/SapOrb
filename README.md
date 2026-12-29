# SapOrb

SapOrb is an open-source, local-first personal app for iOS and Android. It combines personal finance, planning, learning, notes, and an AI assistant.

> SapOrb is in early development and is not ready for daily use yet.

## Principles

- **Your data stays yours.** Data is stored on your device. Sync is optional and runs on a server you host.
- **Bring your own AI.** Use your own API key, or use the app without AI.
- **Works with your agents.** An optional MCP server lets external AI agents read and update your data with permissions you control.
- **International.** English and Indonesian are supported first, with room for more languages.

## Development

Requirements: [Bun](https://bun.sh) 1.4, and Xcode for iOS or Android Studio for Android.

```bash
bun install
bun run mobile:ios      # or bun run mobile:android
```

SapOrb encrypts its database with SQLCipher, so it needs a native build and does not run in Expo Go.

To build with your own app identifier, copy `apps/mobile/.env.example` to `apps/mobile/.env` and fill in the values.

```bash
bun run lint
bun run typecheck
bun run test
```

## Documentation

- [Project plan](docs/PLAN.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Sync and MCP](docs/SYNC.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)

## License

[Apache-2.0](LICENSE)
