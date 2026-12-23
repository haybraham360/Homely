// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const eslintPluginPrettierRecommended = require('eslint-plugin-prettier/recommended');

module.exports = defineConfig([
  expoConfig,
  eslintPluginPrettierRecommended,
  {
    // Edge Functions and the evals script run on Deno and are checked by `deno check` instead.
    ignores: ['dist/*', '.expo/*', 'coverage/*', 'supabase/functions/**', 'scripts/run-evals.ts'],
  },
]);
