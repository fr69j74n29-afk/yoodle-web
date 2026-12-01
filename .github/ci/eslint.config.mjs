// ESLint for yoodle-web (run by .github/workflows/checks.yml). Bug-finding rules only, no style rules.
// The js/ files are classic scripts sharing one global scope (js/README.md), so rules that need to see
// every global (no-undef, no-unused-vars) are off: a function defined in one file is used by another or by onclick="".
import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['mobile/**', 'node_modules/**', 'docs/**', 'supabase/**', '.github/**'] },
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: { ...globals.browser, ...globals.serviceworker },
    },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: {
      ...js.configs.recommended.rules,
      'no-undef': 'off',
      'no-unused-vars': 'off',
      'no-empty': 'off',               // catch(e){} is used on purpose for best-effort calls
      'no-useless-escape': 'off',      // style
      'no-inner-declarations': 'off',
      'no-prototype-builtins': 'off',
      'no-misleading-character-class': 'off',
      'no-redeclare': 'error',
      'no-dupe-keys': 'error',
      'no-unreachable': 'error',
      'no-self-assign': 'error',
      'no-self-compare': 'error',
      'no-unsafe-finally': 'error',
      'no-cond-assign': ['error', 'except-parens'],
      'no-constant-binary-expression': 'error',
      'no-loss-of-precision': 'error',
      'use-isnan': 'error',
      'valid-typeof': 'error',
      'no-fallthrough': 'warn',
      'no-async-promise-executor': 'warn',
      'require-yield': 'warn',
    },
  },
];
