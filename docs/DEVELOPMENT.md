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
│   ├── auth/          # Authentication (PKCE, device-code fallback, token storage)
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

Releases never push to `main`. Each one has two phases, run from `main`: **prepare** opens a version-bump pull request, and **publish** tags the merged commit and uploads the assets. The `gate` check is the only required check. For a diff that touches only version fields it validates the version files and skips the full test jobs; any other change must pass all of them.

### Stable Releases

1. Prepare the version PR:

   ```bash
   gh workflow run release.yml --ref main -f phase=prepare -f bump_type=patch   # Bug fixes (1.2.3 → 1.2.4)
   gh workflow run release.yml --ref main -f phase=prepare -f bump_type=minor   # New features (1.2.3 → 1.3.0)
   gh workflow run release.yml --ref main -f phase=prepare -f bump_type=major   # Breaking changes (1.2.3 → 2.0.0)
   ```

   The workflow bumps the version in `manifest.json`, `package.json`, `package-lock.json`, and `versions.json` on a `release/<version>` branch and opens a PR with `GITHUB_TOKEN`. That requires the repository setting **Allow GitHub Actions to create and approve pull requests**. A PR opened this way does not start its `pull_request` checks by itself: the workflow dispatches CI on the branch, and if the PR still shows no checks, click **Approve workflows to run** on it. If PR creation fails, open the PR from the already-created branch; do not rerun **prepare**.

2. Wait for `gate` to pass, then squash-merge the PR normally. Do not bypass protection.

3. Publish from `main` once the checks on the merge commit have finished:

   ```bash
   gh workflow run release.yml --ref main -f phase=publish
   ```

   The workflow verifies that `main` is the merge of the `release/<version>` PR and that every check on it succeeded. It then builds and attests `main.js`, `manifest.json`, and `styles.css`, tags the merged commit, and creates the release. It does not rerun the tests.

The version bump also sets `manifest-beta.json` to the new stable version if the existing beta's base version is at or below it. For example, a stable `2.3.0` advances `2.3.0-beta.1` to `2.3.0`. A `2.2.1` hotfix preserves `2.3.0-beta.1` so BRAT testers stay on the newer beta line.

Obsidian reads `manifest.json` from `main`, so it can see the new version between the merge and the publish step. Publish promptly after the merge.

If **publish** fails before the tag is pushed, fix the cause and run it again. If it fails after the tag is pushed but before the release exists, create the release from the tag with `gh release create "$VERSION" --verify-tag --generate-notes main.js manifest.json styles.css` after downloading the assets from the failed run's build, or delete the tag and run **publish** again.

### Beta Pre-Releases (BRAT)

Betas follow the same two phases through `prerelease.yml`, and always build `main`:

```bash
gh workflow run prerelease.yml --ref main -f phase=prepare -f bump_type=patch-beta   # 1.2.3 → 1.2.4-beta.0
gh workflow run prerelease.yml --ref main -f phase=prepare -f bump_type=minor-beta   # 1.2.3 → 1.3.0-beta.0
gh workflow run prerelease.yml --ref main -f phase=prepare -f bump_type=major-beta   # 1.2.3 → 2.0.0-beta.0
# merge the PR once gate passes, then:
gh workflow run prerelease.yml --ref main -f phase=publish
```

The prepare phase changes only `manifest-beta.json`. The publish phase ships the beta manifest as `manifest.json` in the prerelease assets for BRAT. To test a feature branch with BRAT, merge it to `main` first.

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
