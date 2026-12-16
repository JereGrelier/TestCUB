import js from '@eslint/js';
import globals from 'globals';

export default [
  {
    ignores: ['vendor/**', 'node_modules/**', 'data/**'],
  },
  js.configs.recommended,
  {
    files: [
      'playwright.config.js',
      'tests/**/*.js',
      'tests/**/*.mjs',
      'scripts/**/*.mjs',
      'eslint.config.js',
    ],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.browser,
        TbmTheme: 'readonly',
      },
    },
  },
  {
    files: ['js/i18n.js'],
    rules: { 'no-redeclare': 'off' },
  },
  {
    files: ['js/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: {
        ...globals.browser,
        maplibregl: 'readonly',
        t: 'readonly',
        tField: 'readonly',
        applyI18nDom: 'readonly',
        TBM_STRINGS: 'readonly',
        TBM_I18N: 'readonly',
        TbmStorage: 'readonly',
        TbmUrlState: 'readonly',
        TbmFavorites: 'readonly',
        GtfsRtDecode: 'readonly',
        TbmAlerts: 'readonly',
        TbmTheme: 'readonly',
        TbmRouteShapes: 'readonly',
        TbmVehicles3d: 'readonly',
        TBM_CONFIG: 'writable',
      },
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
];