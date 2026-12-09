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
  },
}
