import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import obsidian from 'eslint-plugin-obsidianmd';
import globals from 'globals';
import compat from 'eslint-plugin-obsidian-compat';

export default defineConfig({
	files: ['src/**/*.ts'],
	extends: [js.configs.recommended, obsidian.configs.recommended],
	languageOptions: {
		globals: globals.node,
		parserOptions: {
			project: true,
			tsconfigRootDir: import.meta.dirname,
		},
	},
	plugins: { 'obsidian-compat': compat },
	rules: {
		'no-console': 'warn',
		'no-mixed-spaces-and-tabs': ['error', 'smart-tabs'],
		'prefer-const': 'error',
		'@typescript-eslint/ban-ts-comment': 'error',
		'@typescript-eslint/no-explicit-any': 'error',
		'@typescript-eslint/no-require-imports': 'error',
		'@typescript-eslint/no-unused-vars': [
			'error',
			{ argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
		],
		'obsidian-compat/no-global-document': 'warn',
		'obsidian-compat/no-global-this': 'warn',
		'obsidian-compat/no-bare-timers': 'warn',
		'obsidian-compat/no-static-styles': 'warn',
		'obsidian-compat/no-deprecated-display': 'warn',
		'obsidian-compat/no-deprecated-slider-api': 'error',
	},
});
