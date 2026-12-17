import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const VERSION_FILES = new Set([
	'package.json',
	'package-lock.json',
	'manifest.json',
	'manifest-beta.json',
	'versions.json',
]);

function withoutVersion(file, text) {
	const data = JSON.parse(text);
	if (file === 'package-lock.json') {
		delete data.version;
		if (data.packages?.['']) delete data.packages[''].version;
	} else if (file !== 'versions.json') {
		delete data.version;
	}
	return data;
}

function sameJson(a, b) {
	return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * True when every changed file is a version file and the change is only a version bump:
 * manifests and package files differ only in their version fields, and versions.json only gains keys.
 * `show(ref, file)` returns the file's text at `ref`, or null when it does not exist there.
 */
export function isVersionOnly(files, show) {
	if (!files.length) return false;
	for (const file of files) {
		if (!VERSION_FILES.has(file)) return false;
		const before = show('base', file);
		const after = show('head', file);
		if (before === null || after === null) return false;
		try {
			if (file === 'versions.json') {
				const base = JSON.parse(before);
				const head = JSON.parse(after);
				if (!Object.entries(base).every(([key, value]) => head[key] === value)) return false;
			} else if (!sameJson(withoutVersion(file, before), withoutVersion(file, after))) {
				return false;
			}
		} catch {
			return false;
		}
	}
	return true;
}

function git(...args) {
	return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const [base = 'origin/main'] = process.argv.slice(2);
	const files = git('diff', '--name-only', `${base}...HEAD`).split('\n').filter(Boolean);
	const mergeBase = git('merge-base', base, 'HEAD').trim();
	const show = (side, file) => {
		try {
			return git('show', `${side === 'base' ? mergeBase : 'HEAD'}:${file}`);
		} catch {
			return null;
		}
	};
	const versionOnly = isVersionOnly(files, show);
	console.log(`changed files: ${files.join(', ') || '(none)'}`);
	console.log(`version-only: ${versionOnly}`);
	if (process.env.GITHUB_OUTPUT)
		appendFileSync(process.env.GITHUB_OUTPUT, `version_only=${versionOnly}\n`);
}
