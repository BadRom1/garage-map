const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  { ignores: ['.expo/', 'android/', 'dist/'] },
  expoConfig,
  {
    // Ne sert qu’au compilateur de React, que l’appli n’utilise pas.
    rules: { 'react-hooks/preserve-manual-memoization': 'off' },
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { parserOptions: { projectService: true } },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
    },
  },
]);
