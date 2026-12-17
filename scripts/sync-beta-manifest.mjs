// After a stable bump, reset manifest-beta.json to the stable version unless
// the beta line is already ahead of it, so BRAT users never get a downgrade.
import { readFileSync, writeFileSync } from 'node:fs';

export function syncedBetaVersion(stableVersion, betaVersion) {
	const toParts = (version) =>
		version
			.replace(/-beta\.\d+$/, '')
			.split('.')
			.map(Number);
	const stable = toParts(stableVersion);
	const betaBase = toParts(betaVersion);
	const firstDifference = betaBase.findIndex((part, index) => part !== stable[index]);
	const betaIsAhead = firstDifference !== -1 && betaBase[firstDifference] > stable[firstDifference];
	return betaIsAhead ? betaVersion : stableVersion;
}

if (import.meta.url === `file://${process.argv[1].replaceAll('\\', '/')}`) {
	const stableManifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
	const betaManifest = JSON.parse(readFileSync('manifest-beta.json', 'utf8'));
	betaManifest.version = syncedBetaVersion(stableManifest.version, betaManifest.version);
	writeFileSync('manifest-beta.json', JSON.stringify(betaManifest, null, '\t') + '\n');
}
