import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const workflow = readFileSync('.github/workflows/release.yml', 'utf8');
const releaseSteps = workflow
	.split(/^  release:$/m)[1]
	.split(/^      - /m)
	.slice(1);

describe('stable release workflow', () => {
	it.each([
		['2.3.0-beta.1', '2.2.1', '2.3.0-beta.1'],
		['2.3.0-beta.1', '2.3.0', '2.3.0'],
		['2.9.0-beta.1', '2.10.0', '2.10.0'],
	])('updates beta %s for stable %s to %s', (betaVersion, stableVersion, expectedVersion) => {
		const bump = releaseSteps.find((step) => step.startsWith('name: Bump version'));
		const script = bump
			?.split("          node --input-type=module <<'JS'\n")[1]
			?.split('\n          JS')[0];
		expect(script).toBeDefined();
		const dir = mkdtempSync(join(tmpdir(), 'stable-release-'));
		try {
			writeFileSync(join(dir, 'manifest-beta.json'), JSON.stringify({ version: betaVersion }));
			writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ version: stableVersion }));
			const result = spawnSync(process.execPath, ['--input-type=module'], {
				cwd: dir,
				input: script,
			});
			expect(result.status).toBe(0);
			const manifest = JSON.parse(readFileSync(join(dir, 'manifest-beta.json'), 'utf8'));
			expect(manifest.version).toBe(expectedVersion);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it('completes the build and attestation before pushing the version and tag', () => {
		const build = releaseSteps.findIndex((step) => step.includes('run: npm run build'));
		const attest = releaseSteps.findIndex((step) =>
			step.includes('actions/attest-build-provenance')
		);
		const push = releaseSteps.findIndex((step) => step.includes('--atomic'));

		expect(build).toBeGreaterThanOrEqual(0);
		expect(attest).toBeGreaterThan(build);
		expect(push).toBeGreaterThan(attest);
	});

	it('stages every asset in a draft before pushing and publishes it after the push', () => {
		const draft = releaseSteps.findIndex((step) => step.includes('softprops/action-gh-release@'));
		const push = releaseSteps.findIndex((step) => step.includes('--atomic'));
		expect(draft).toBeGreaterThanOrEqual(0);
		expect(push).toBeGreaterThan(draft);
		expect(releaseSteps[draft]).toMatch(/^          draft: true$/m);
		expect(releaseSteps[draft]).toMatch(/^          fail_on_unmatched_files: true$/m);
		expect(releaseSteps[draft]).toMatch(
			/^          files: \|\n            main\.js\n            manifest\.json\n            styles\.css$/m
		);
		expect(releaseSteps[push]).toContain('--force-with-lease');
		expect(releaseSteps[push + 1]).toMatch(
			/^        run: gh release edit "\$VERSION" --draft=false --verify-tag$/m
		);
	});

	it('allows only the atomic push and requires successful asset staging before it', () => {
		const draft = releaseSteps.find((step) => step.includes('softprops/action-gh-release@'));
		const pushes = releaseSteps.flatMap((step) =>
			Array.from(step.matchAll(/\bgit\s+push\b/g), () => step)
		);

		expect(pushes).toHaveLength(1);
		expect(pushes[0]).toMatch(/\bgit\s+push\b[^\n]*--atomic\b/);
		expect(draft).toBeDefined();
		// Preserve Actions' default success gating between staging and pushing.
		for (const step of [draft!, pushes[0]]) {
			expect(step).not.toMatch(/^        (?:if|continue-on-error):/m);
		}
	});

	it('protects the existing draft on rerun and documents how to finish publishing it', () => {
		const guard = releaseSteps.findIndex((step) => step.startsWith('name: Check release refs'));
		const draft = releaseSteps.findIndex((step) => step.includes('softprops/action-gh-release@'));
		expect(guard).toBeGreaterThanOrEqual(0);
		expect(draft).toBeGreaterThan(guard);

		const script = releaseSteps[guard].split('        run: |\n')[1];
		const fakeGit =
			'git() { printf "bump-commit refs/heads/main\\nbump-commit refs/tags/2.2.1\\n"; }';
		const rerun = spawnSync('bash', ['-e', '-c', fakeGit + '\n' + script], {
			env: { ...process.env, RELEASE_BRANCH: 'main', VERSION: '2.2.1' },
			encoding: 'utf8',
		});
		expect(rerun.status).toBe(1);
		expect(rerun.stdout).toContain('refs/tags/2.2.1 already exists');

		const recovery = readFileSync('docs/DEVELOPMENT.md', 'utf8');
		expect(recovery).toContain('git merge-base --is-ancestor "refs/tags/$VERSION" origin/main');
		expect(recovery).toContain('gh release view "$VERSION" --json isDraft,assets');
		expect(recovery).toContain('gh release edit "$VERSION" --draft=false --verify-tag');
	});
});
