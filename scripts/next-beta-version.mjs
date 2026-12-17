// Computes the next beta version and writes it to manifest-beta.json.
// patch-beta continues an existing beta line ahead of stable, otherwise starts
// the next patch at beta.0; minor-beta and major-beta always start a new line.
import { readFileSync, writeFileSync } from 'node:fs';

const BETA_PATTERN = /^(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$/;

function compareParts(left, right) {
	for (let index = 0; index < 3; index++) {
		if (left[index] !== right[index]) return left[index] > right[index] ? 1 : -1;
	}
	return 0;
}

export function nextBetaVersion(bump, stableVersion, currentBetaVersion) {
	const stable = BETA_PATTERN.exec(stableVersion);
	const beta = BETA_PATTERN.exec(currentBetaVersion);
	if (!stable || stable[4] !== undefined || !beta) {
		throw new Error(`Unexpected versions: stable=${stableVersion} beta=${currentBetaVersion}`);
	}
	const [major, minor, patch] = stable.slice(1, 4).map(Number);
	if (bump === 'major-beta') return `${major + 1}.0.0-beta.0`;
	if (bump === 'minor-beta') return `${major}.${minor + 1}.0-beta.0`;
	if (bump !== 'patch-beta') throw new Error(`Unknown bump: ${bump}`);

	const betaBase = beta.slice(1, 4).map(Number);
	const betaIsAhead = compareParts(betaBase, [major, minor, patch]) > 0;
	if (beta[4] !== undefined && betaIsAhead) {
		return `${betaBase.join('.')}-beta.${Number(beta[4]) + 1}`;
	}
	return `${major}.${minor}.${patch + 1}-beta.0`;
}

if (import.meta.url === `file://${process.argv[1].replaceAll('\\', '/')}`) {
	const stableManifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
	const betaManifest = JSON.parse(readFileSync('manifest-beta.json', 'utf8'));
	const version = nextBetaVersion(process.argv[2], stableManifest.version, betaManifest.version);
	betaManifest.version = version;
	writeFileSync('manifest-beta.json', JSON.stringify(betaManifest, null, '\t') + '\n');
	process.stdout.write(version + '\n');
}
