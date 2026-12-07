# Development

## Prerequisites

- Node.js 24 (the version used in CI)
- npm
- Obsidian (for testing)

## Setup

```bash
git clone https://github.com/JeffSteinbok/obsidian-onedrive.git
cd obsidian-onedrive
npm ci
```

## Commands

```bash
npm run dev          # Development build (watch mode)
npm run build        # Production build
npm test             # Run tests
npm run test:watch   # Tests in watch mode
npm run test:coverage # Coverage report
npm run lint         # Linter
npm run format       # Format code
npm run format:check # Check formatting
```

## Project Structure

```
obsidian-onedrive/
├── src/
│   ├── auth/          # Authentication (Device Code Flow, token storage)
│   ├── api/           # OneDrive API client (Graph API, chunked upload)
│   ├── i18n/          # Localization and translations
│   ├── sync/          # Sync engine (event manager, conflict resolver)
│   ├── ui/            # User interface (settings, status bar, modals)
│   ├── utils/         # Utilities (errors, logger, retry, path utils)
│   ├── constants.ts   # Constants (endpoints, scopes, client ID)
│   ├── main.ts        # Plugin entry point
│   └── types.ts       # TypeScript interfaces
├── tests/
│   ├── unit/          # Unit tests
│   └── fixtures/      # Test fixtures
├── manifest.json      # Plugin manifest
└── package.json       # Dependencies and scripts
```

## Release Workflows

### Stable Releases

Dispatch the release workflow from `main`. A dispatch from any other ref fails before checkout.

```bash
gh workflow run release.yml --ref main -f bump_type=patch   # Bug fixes (1.2.3 → 1.2.4)
gh workflow run release.yml --ref main -f bump_type=minor   # New features (1.2.3 → 1.3.0)
gh workflow run release.yml --ref main -f bump_type=major   # Breaking changes (1.2.3 → 2.0.0)
```

The workflow:

1. Runs tests and bumps the version in `manifest.json`, `package.json`, `package-lock.json`, and `versions.json`.
2. Builds and attests the artifacts, then uploads `main.js`, `manifest.json`, and `styles.css` to a draft release.
3. Pushes the version commit and its matching tag to GitHub together in one atomic push.
4. Publishes the existing draft in a single GitHub CLI call.

The version bump also sets `manifest-beta.json` to the new stable version if the existing beta's base version is at or below it. For example, a stable `2.3.0` advances `2.3.0-beta.1` to `2.3.0`. A `2.2.1` hotfix preserves `2.3.0-beta.1` so BRAT testers stay on the newer beta line.

Obsidian can see the new manifest version during the short interval between the push and publication. If publication fails, that interval lasts until the draft is published.

Use the workflow to create stable releases. If a run fails after the atomic push, recover by publishing its existing draft. From a checkout with the repository as `origin`, use the version printed by the run and confirm the tag is on `main` before inspecting the release:

```bash
VERSION=1.2.3 # Replace with the version from the failed run
git fetch origin main --tags &&
  git merge-base --is-ancestor "refs/tags/$VERSION" origin/main &&
  gh release view "$VERSION" --json isDraft,assets --jq '{isDraft, assets: [.assets[].name]}'
```

If the checks succeed and the release is still a draft with all three assets, publish it:

```bash
gh release edit "$VERSION" --draft=false --verify-tag
```

If it is already public with all three assets, recovery is complete. If the tag has yet to be pushed, leave the draft unpublished and dispatch a fresh run with `--ref main`. A `main`-moved error means the original checkout is stale and a fresh dispatch will pick up the latest `main`.

### Beta Pre-Releases (BRAT)

Use the prerelease workflow for beta testing via [BRAT](https://github.com/TfTHacker/obsidian42-brat):

```bash
gh workflow run prerelease.yml -f bump_type=patch-beta   # 1.2.3 → 1.2.4-beta.0
gh workflow run prerelease.yml -f bump_type=minor-beta   # 1.2.3 → 1.3.0-beta.0
gh workflow run prerelease.yml -f bump_type=major-beta   # 1.2.3 → 2.0.0-beta.0
```

For a dispatch from `main`, the workflow starts from the dispatch SHA, commits the beta manifest bump, and builds and tags that commit. For a feature branch dispatch, the workflow starts with the current `main`, commits the beta manifest bump, and merges the branch's dispatch SHA in a detached checkout. The beta tag points to that merge commit when a merge is needed. The workflow publishes only the manifest bump on `main` and records the tagged build commit in the prerelease notes and build provenance.

The workflow builds and attests the assets before atomically pushing the manifest bump and tag. It then creates the GitHub prerelease.

If the merge conflicts, resolve the conflict on the feature branch and dispatch again. If `main` moves before the atomic push, the push fails without updating either ref. Dispatch a fresh run from the intended branch to pick up the latest `main`. For a `main` beta, a fresh dispatch is required because rerunning the old run still uses the old dispatch SHA.

### Version Files

- `manifest.json` — Stable version (used by Obsidian Community Plugins)
- `manifest-beta.json` — Beta version (used by BRAT)
- `package.json` — NPM package version (kept in sync with stable)
- `versions.json` — Version history for Obsidian compatibility

## Guidelines

- Follow existing code style (`npm run format`)
- Write tests for new features
- Update documentation as needed
- Use conventional commit messages

## Automated Issue Implementation

Maintainer-approved issues may be implemented by repository automation; any generated pull request must still pass normal CI and human review before it can be merged.

## Bug-Fix Postmortems

> [!NOTE]
> **Postmortems run through Steward.** After each bug-fix merge, the
> maintainer's Orca bot, Steward, runs the postmortem using
> `.github/skills/postmortem/SKILL.md`. Codex prepares a hardening PR when
> warranted, Claude reviews it independently, and Steward posts the writeup on
> the bug issue. The maintainer merges hardening PRs. The GitHub Actions
> postmortem workflows remain disabled.

See [Postmortem Process](POSTMORTEM.md) for the review and publication steps.
