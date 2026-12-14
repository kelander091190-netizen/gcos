module.exports = {
  parser: '@typescript-eslint/parser',
  parserOptions: { ecmaVersion: 2022, sourceType: 'module', ecmaFeatures: { jsx: true } },
  plugins: ['@typescript-eslint'],
  extends: ['eslint:recommended', 'plugin:@typescript-eslint/recommended'],
  env: { browser: true, node: true, es2022: true },
  ignorePatterns: ['.next', 'node_modules', 'next-env.d.ts'],
  rules: {
    // Inherited from the user-confirmed NEW UI source. We keep these visible
    // as warnings instead of deleting assertions or hiding the source debt.
    '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
    // The delivered source contains eslint-disable comments for rules from
    // plugins that are not part of this workspace; define them explicitly.
    '@next/next/no-img-element': 'off',
    'react-hooks/exhaustive-deps': 'off',
  },
};
