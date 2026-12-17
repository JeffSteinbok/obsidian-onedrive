# Copilot Instructions

## Releases

**Never create releases manually** (e.g., `gh release create`) and **never push to `main`**. Releases go through a version-bump pull request:

```bash
gh workflow run release.yml --ref main -f phase=prepare -f bump_type=patch   # or minor / major
# wait for the `gate` check, merge the release/<version> PR, then:
gh workflow run release.yml --ref main -f phase=publish
```

See [Release Workflows](../docs/DEVELOPMENT.md#release-workflows) for betas and recovery. Manual releases bypass CI and can cause version inconsistencies.

## Repository Rules For Agents

- Never push directly to `main`, and never use admin bypass to skip branch protection or required checks.
- Work on a branch and open a pull request. Wait for every check to pass before merging.
- Version bumps and releases go through the release workflows above, which open a version-bump PR.

## Build & Test

```bash
npm run build    # tsc + esbuild → main.js
npx vitest run   # run all unit tests
```

## Deploy to Test Vault

```bash
cp main.js ~/Documents/JeffBrain-Octo/JeffBrain-Octo/.obsidian/plugins/onedrive-sync/main.js
```

Then reload the plugin in Obsidian.

## Postmortems

> [!NOTE]
> **Postmortems run through Steward.** After each bug-fix merge, the
> maintainer's Orca bot, Steward, runs the postmortem using
> `.github/skills/postmortem/SKILL.md`. Codex prepares a hardening PR when
> warranted, Claude reviews it independently, and Steward posts the writeup on
> the bug issue. The maintainer merges hardening PRs. The GitHub Actions
> postmortem workflows remain disabled.

See [Postmortem Process](../docs/POSTMORTEM.md) for the current workflow.
