/* eslint-env node */
module.exports = {
  root: true,
  parser: '@typescript-eslint/parser',
  plugins: ['@typescript-eslint', 'react-hooks'],
  extends: [
    'eslint:recommended',
    'plugin:@typescript-eslint/recommended',
    'plugin:react-hooks/recommended',
  ],
  env: { browser: true, es2022: true },
  ignorePatterns: ['dist', 'src/wasm/pkg', 'src/types/generated', 'src/components/ui'],
  rules: {
    '@typescript-eslint/no-explicit-any': 'error',
    // three.js is heavy: only the lazy-loaded avatar3d folder may import it (AD63c).
    'no-restricted-imports': ['error', { patterns: [{ group: ['three', 'three/*', '@react-three/*'], message: 'Import three.js only inside src/components/avatar3d (it is lazy-loaded).' }] }],
  },
  overrides: [
    { files: ['src/components/avatar3d/**/*.{ts,tsx}'], rules: { 'no-restricted-imports': 'off' } },
  ],
}
