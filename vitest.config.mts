import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
	oxc: { decorator: { legacy: true } },
	resolve: {
		alias: {
			obsidian: path.resolve(import.meta.dirname, 'tests/__mocks__/obsidian.ts'),
		},
	},
	test: {
		globals: true,
		environment: 'node',
		setupFiles: ['./tests/setup.ts'],
		coverage: {
			provider: 'v8',
			reporter: ['text', 'json', 'html'],
			// Use product sources, including the settings view exercised by unit tests.
			include: ['src/*.ts', 'src/!(ui)/**/*.ts', 'src/ui/settings.ts'],
			thresholds: {
				// Global minimums - fail CI if overall coverage drops
				lines: 78,
				branches: 74,
				functions: 70,
				statements: 77,

				'src/auth/authProvider.ts': {
					lines: 95,
				},
				'src/auth/deviceCodeFlow.ts': {
					lines: 90,
				},
				'src/main.ts': {
					lines: 70,
				},
				'src/ui/settings.ts': {
					lines: 10,
				},

				// Critical sync/api code needs higher coverage
				'src/sync/syncEngine.ts': {
					lines: 80,
					branches: 70,
				},
				'src/sync/syncState.ts': {
					lines: 80,
				},
				'src/api/oneDriveClient.ts': {
					lines: 80,
				},
				'src/api/chunkUpload.ts': {
					lines: 90,
				},
				'src/sync/conflictResolver.ts': {
					lines: 90,
				},
			},
		},
	},
});
