import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ES module without type declarations
import { nextBetaVersion } from '../../../scripts/next-beta-version.mjs';
// @ts-expect-error plain ES module without type declarations
import { syncedBetaVersion } from '../../../scripts/sync-beta-manifest.mjs';
// @ts-expect-error plain ES module without type declarations
import { isVersionOnly } from '../../../scripts/classify-changes.mjs';

const read = (path: string) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
const release = read('.github/workflows/release.yml');
const prerelease = read('.github/workflows/prerelease.yml');
const ci = read('.github/workflows/ci.yml');

describe('stable release helpers', () => {
	it.each([
		['2.2.1', '2.3.0-beta.1', '2.3.0-beta.1'],
		['2.3.0', '2.3.0-beta.1', '2.3.0'],
		['2.10.0', '2.9.0-beta.1', '2.10.0'],
	])('for stable %s keeps or resets beta %s to %s', (stable, beta, expected) => {
		expect(syncedBetaVersion(stable, beta)).toBe(expected);
	});
});

describe('beta version helper', () => {
	it.each([
		['patch-beta', '2.2.0', '2.2.0', '2.2.1-beta.0'],
		['patch-beta', '2.2.0', '2.2.1-beta.0', '2.2.1-beta.1'],
		['patch-beta', '2.2.1', '2.2.1-beta.3', '2.2.2-beta.0'],
		['minor-beta', '2.2.4', '2.2.5-beta.0', '2.3.0-beta.0'],
		['major-beta', '2.2.4', '2.2.5-beta.0', '3.0.0-beta.0'],
	])('%s from stable %s and beta %s gives %s', (bump, stable, beta, expected) => {
		expect(nextBetaVersion(bump, stable, beta)).toBe(expected);
	});

	it('rejects an unknown bump', () => {
		expect(() => nextBetaVersion('huge', '2.2.0', '2.2.0')).toThrow('Unknown bump');
	});
});

describe('version-only classification', () => {
	const json = (value: unknown) => JSON.stringify(value);
	const show =
		(base: Record<string, string>, head: Record<string, string>) => (side: string, file: string) =>
			(side === 'base' ? base[file] : head[file]) ?? null;

	it('treats a pure version bump as version-only', () => {
		const base = {
			'manifest.json': json({ version: '1.0.0', minAppVersion: '1.0.0' }),
			'versions.json': json({ '1.0.0': '1.0.0' }),
		};
		const head = {
			'manifest.json': json({ version: '1.0.1', minAppVersion: '1.0.0' }),
			'versions.json': json({ '1.0.0': '1.0.0', '1.0.1': '1.0.0' }),
		};
		expect(isVersionOnly(Object.keys(head), show(base, head))).toBe(true);
	});

	it.each([
		['source changes', ['src/main.ts'], {}, {}],
		['an empty diff', [], {}, {}],
		[
			'a dependency change',
			['package.json'],
			{ 'package.json': JSON.stringify({ version: '1', dependencies: { a: '1' } }) },
			{ 'package.json': JSON.stringify({ version: '2', dependencies: { a: '2' } }) },
		],
		[
			'a minAppVersion change',
			['manifest.json'],
			{ 'manifest.json': JSON.stringify({ version: '1', minAppVersion: '1.0.0' }) },
			{ 'manifest.json': JSON.stringify({ version: '2', minAppVersion: '1.5.0' }) },
		],
		[
			'a rewritten versions.json entry',
			['versions.json'],
			{ 'versions.json': JSON.stringify({ '1.0.0': '1.0.0' }) },
			{ 'versions.json': JSON.stringify({ '1.0.0': '9.0.0' }) },
		],
	])('does not treat %s as version-only', (_name, files, base, head) => {
		expect(isVersionOnly(files, show(base, head))).toBe(false);
	});
});

describe('release workflows', () => {
	it.each([
		['release.yml', release],
		['prerelease.yml', prerelease],
	])('%s never pushes a branch to main and needs no personal token', (_name, workflow) => {
		expect(workflow).not.toContain('PAT_TOKEN');
		expect(workflow).not.toMatch(/--atomic|--force/);
		const pushes = workflow.match(/git push[^\n]*/g) ?? [];
		expect(pushes.length).toBeGreaterThan(0);
		for (const push of pushes) {
			expect(push).toMatch(/refs\/heads\/\$BRANCH|refs\/tags\/\$VERSION/);
			expect(push).not.toMatch(/refs\/heads\/main/);
		}
	});

	it.each([
		['release.yml', release],
		['prerelease.yml', prerelease],
	])('%s has separate prepare and publish phases that only run from main', (_name, workflow) => {
		expect(workflow).toMatch(/- prepare\n\s+- publish/);
		expect(workflow).toContain(
			"github.event.inputs.phase == 'prepare' && github.ref == 'refs/heads/main'"
		);
		expect(workflow).toContain(
			"github.event.inputs.phase == 'publish' && github.ref == 'refs/heads/main'"
		);
	});

	it('publishes only a merged version PR whose checks all passed, without rerunning tests', () => {
		for (const workflow of [release, prerelease]) {
			const publish = workflow.split(/^  publish:$/m)[1];
			expect(publish).toContain('.head.ref == ("release/" + $version)');
			expect(publish).toContain('check-runs');
			expect(publish).not.toMatch(/run: (npm run lint|npx vitest)/);
			const verify = publish.indexOf('Verify the merged');
			const build = publish.indexOf('run: npm run build');
			const attest = publish.indexOf('actions/attest-build-provenance');
			const tag = publish.indexOf('git push origin "refs/tags/$VERSION"');
			expect(verify).toBeGreaterThanOrEqual(0);
			expect(build).toBeGreaterThan(verify);
			expect(attest).toBeGreaterThan(build);
			expect(tag).toBeGreaterThan(attest);
		}
	});

	it('uploads exactly the three plugin files', () => {
		expect(release).toContain('main.js manifest.json styles.css');
		expect(prerelease).toContain('main.js manifest.json styles.css');
		expect(prerelease).toContain('cp manifest-beta.json manifest.json');
	});
});

describe('CI gate', () => {
	it('always runs and aggregates the full jobs unless the change is version-only', () => {
		const gate = ci.split(/^  gate:$/m)[1];
		expect(gate).toContain('if: always()');
		expect(gate).toContain('needs: [changes, build-and-test, timezone-tests]');
		expect(ci).toMatch(
			/build-and-test:\n    needs: changes\n    if: needs\.changes\.outputs\.version_only != 'true'/
		);
		expect(ci).toMatch(
			/timezone-tests:\n    needs: changes\n    if: needs\.changes\.outputs\.version_only != 'true'/
		);
	});

	it('always runs the full suite for pushes to main', () => {
		expect(ci).toContain('if [[ "$GITHUB_EVENT_NAME" == push ]]');
	});
});
