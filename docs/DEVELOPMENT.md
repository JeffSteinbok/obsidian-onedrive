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

Use the release workflow to create a new stable release:

```bash
gh workflow run release.yml -f bump_type=patch   # Bug fixes (1.2.3 → 1.2.4)
gh workflow run release.yml -f bump_type=minor   # New features (1.2.3 → 1.3.0)
gh workflow run release.yml -f bump_type=major   # Breaking changes (1.2.3 → 2.0.0)
```

The workflow:

1. Runs tests and bumps the version in `manifest.json`, `package.json`, `package-lock.json`, and `versions.json`.
2. Builds and attests the artifacts, then uploads `main.js`, `manifest.json`, and `styles.css` to a draft release.
3. Pushes the version commit and its matching tag to GitHub together in one atomic push.
4. Publishes the existing draft in a single GitHub CLI call.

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

If it is already public with all three assets, recovery is complete. If the tag has yet to be pushed, leave the draft unpublished and dispatch a fresh run from the current branch.

### Beta Pre-Releases (BRAT)

Use the prerelease workflow for beta testing via [BRAT](https://github.com/TfTHacker/obsidian42-brat):

```bash
gh workflow run prerelease.yml -f bump_type=patch-beta   # 1.2.3 → 1.2.4-beta.0
gh workflow run prerelease.yml -f bump_type=minor-beta   # 1.2.3 → 1.3.0-beta.0
gh workflow run prerelease.yml -f bump_type=major-beta   # 1.2.3 → 2.0.0-beta.0
```

**Key feature:** You can trigger a prerelease from any branch:

- From `main`: Builds and releases current main code
- From a feature branch: Builds from that branch's code, but commits `manifest-beta.json` to `main`

This allows testing unmerged PR code via BRAT without polluting PR branches with version bumps.

The workflow:

1. Checks out `main`
2. Merges the triggering branch (if not main) for the build
3. Bumps `manifest-beta.json` version
4. Commits only `manifest-beta.json` to `main`
5. Builds artifacts from merged code
6. Creates a GitHub pre-release

If there's a merge conflict, the workflow fails with a clear error — resolve the conflict first.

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
