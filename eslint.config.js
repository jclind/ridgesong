import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'dist-check', 'node_modules', '.netlify', 'ios'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  { files: ['src/**/*.ts', 'tools/browser/pages/**/*.ts'], languageOptions: { globals: globals.browser } },
  { files: ['tests/**/*.ts', 'tools/**/*.mjs', '*.config.{js,ts}'], languageOptions: { globals: globals.node } },
);
