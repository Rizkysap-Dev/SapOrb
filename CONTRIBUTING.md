# Contributing to SapOrb

Thank you for contributing. All repository content is written in English, including code, comments, commits, issues, pull requests, and documentation.

## Workflow

1. Open or find an issue that describes the change.
2. Create a branch from `main`.
3. Make focused commits.
4. Open a pull request that links the issue.
5. Wait for CI to pass and address review feedback.
6. Squash merge into `main` and delete the branch.

`main` must always be in a releasable state. Changes reach `main` through pull requests.

## Branches

Use `<type>/<short-description>`, for example:

- `feat/wallet-list`
- `fix/bill-due-date`
- `docs/install-guide`
- `chore/update-deps`

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org/):

```text
feat(finance): add wallet transfer
fix(sync): keep tombstones after reconnect
docs: explain MCP permissions
```

Allowed types: `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.

## Issues

Label issues with a type (`type: bug`, `type: feature`, `type: docs`) and an area (`area: finance`, `area: growth`, `area: ai`, `area: sync`, `area: core`).

## Pull requests

- Keep each pull request focused on one change.
- Fill in the pull request template.
- Add screenshots for UI changes.
- Add or update tests for logic changes.
- Add translations for every new user-facing string.

## Releases

SapOrb follows [Semantic Versioning](https://semver.org/). Development starts at `v0.1.0`, and `v1.0.0` marks a stable data format. Each release is tagged and published as a GitHub Release with notes from [CHANGELOG.md](CHANGELOG.md).
