import js from '@eslint/js';
import boundaries from 'eslint-plugin-boundaries';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Layer rules follow ARCHITECTURE_DESIGN.md Sections 7.2 and 7.4, and TD-049 (amended in M4.1).
// A layer lists only what it MAY import; everything else is rejected.
// A shared folder may always import its own files.
// Inside src/modules/<module>, a file's layer comes from its suffix: <module>.<layer>.ts.
const layer = (...categories) => ({ file: { categories } });
const ownModule = (...categories) => ({
  file: { categories },
  element: { type: 'module', captured: { name: '{{ from.element.captured.name }}' } },
});
const shared = (...types) => ({ element: { type: types } });

const policies = [
  {
    from: layer('routes'),
    allow: [{ to: ownModule('controller', 'schema') }, { to: shared('middleware', 'utils') }],
  },
  {
    from: layer('controller'),
    allow: [{ to: ownModule('service', 'mappers', 'schema') }, { to: shared('utils') }],
  },
  {
    // A service may call other modules' services, never their repositories or models.
    from: layer('service'),
    allow: [
      { to: ownModule('repository') },
      { to: layer('service') },
      { to: shared('gateway', 'utils', 'config') },
    ],
  },
  {
    // The data layer helpers (error translation, plain records) are for repositories and models.
    from: layer('repository'),
    allow: [{ to: ownModule('model') }, { to: shared('database', 'utils') }],
  },
  { from: layer('model'), allow: [{ to: shared('database', 'utils') }] },
  { from: layer('mappers', 'schema'), allow: [{ to: shared('utils') }] },
  {
    // A module's tests sit beside its files (TD-049) and may use every layer of their own module,
    // to set up and inspect data, and the shared data layer helpers and utilities.
    from: { file: { categories: ['test'] }, element: { type: 'module' } },
    allow: [
      {
        to: ownModule(
          'routes',
          'controller',
          'service',
          'repository',
          'model',
          'mappers',
          'schema',
        ),
      },
      { to: shared('database', 'utils') },
    ],
  },
  {
    from: shared('middleware'),
    allow: [{ to: layer('service') }, { to: shared('middleware', 'utils', 'config') }],
  },
  { from: shared('gateway'), allow: [{ to: shared('gateway', 'utils', 'config') }] },
  { from: shared('lifecycle'), allow: [{ to: shared('database', 'utils', 'lifecycle') }] },
  // The data library lives here: connection, conventions, error translation, plain records (TD-014).
  { from: shared('database'), allow: [{ to: shared('database', 'utils') }] },
  { from: shared('utils'), allow: [{ to: shared('utils') }] },
  { from: shared('config'), allow: [{ to: shared('config') }] },
];

const mediaSdkRestriction = {
  paths: [
    {
      name: 'cloudinary',
      message: 'Only the media gateway (src/gateways/media) may import the media SDK.',
    },
  ],
  patterns: [
    {
      group: ['cloudinary/*'],
      message: 'Only the media gateway (src/gateways/media) may import the media SDK.',
    },
  ],
};

const dataLibraryMessage =
  'Only src/database, models, and repositories may import the data library (TD-014).';
const dataLibraryRestriction = {
  paths: ['mongoose', 'mongodb'].map((name) => ({ name, message: dataLibraryMessage })),
  patterns: [{ group: ['mongoose/*', 'mongodb/*'], message: dataLibraryMessage }],
};

const restrictedImports = (...restrictions) => [
  'error',
  {
    paths: restrictions.flatMap((restriction) => restriction.paths),
    patterns: restrictions.flatMap((restriction) => restriction.patterns),
  },
];

export default defineConfig([
  globalIgnores(['dist', 'coverage']),

  js.configs.recommended,
  ...tseslint.configs.recommended,

  {
    files: ['**/*.ts'],
    languageOptions: { globals: globals.node },
  },

  {
    files: ['src/**/*.ts'],
    plugins: { boundaries },
    settings: {
      // Patterns are relative to this folder, wherever ESLint is started from (for example the git hook).
      'boundaries/root-path': import.meta.dirname,
      'import/resolver': {
        typescript: {
          project: `${import.meta.dirname}/tsconfig.json`,
          conditionNames: ['source', 'import', 'node'],
        },
      },
      'boundaries/elements': [
        { type: 'module', pattern: 'src/modules/*', capture: ['name'] },
        { type: 'middleware', pattern: 'src/middleware' },
        { type: 'gateway', pattern: 'src/gateways' },
        { type: 'lifecycle', pattern: 'src/lifecycle' },
        { type: 'database', pattern: 'src/database' },
        { type: 'utils', pattern: 'src/utils' },
        { type: 'config', pattern: 'src/config' },
      ],
      'boundaries/files': [
        { category: 'routes', pattern: '**/*.routes.ts' },
        { category: 'controller', pattern: '**/*.controller.ts' },
        { category: 'service', pattern: '**/*.service.ts' },
        { category: 'repository', pattern: '**/*.repository.ts' },
        { category: 'model', pattern: '**/*.model.ts' },
        { category: 'mappers', pattern: '**/*.mappers.ts' },
        { category: 'schema', pattern: '**/*.schema.ts' },
        { category: 'test', pattern: 'src/modules/*/*.test.ts' },
      ],
    },
    rules: {
      'boundaries/dependencies': ['error', { default: 'disallow', checkInternals: true, policies }],

      // The environment is read in one place only: src/config (TD-046).
      'no-restricted-properties': [
        'error',
        {
          object: 'process',
          property: 'env',
          message: 'Read settings from the validated configuration in src/config.',
        },
      ],

      // Only the media gateway may import the media service SDK (ARCHITECTURE_DESIGN.md 7.4), and
      // only the data layer may import the data library (TD-014).
      'no-restricted-imports': restrictedImports(mediaSdkRestriction, dataLibraryRestriction),
    },
  },

  {
    files: ['src/gateways/media/**/*.ts'],
    rules: { 'no-restricted-imports': restrictedImports(dataLibraryRestriction) },
  },

  {
    // Where the data library is allowed. Tests may use it to set up and inspect data.
    files: [
      'src/database/**/*.ts',
      'src/modules/*/*.model.ts',
      'src/modules/*/*.repository.ts',
      'src/**/*.test.ts',
    ],
    rules: { 'no-restricted-imports': restrictedImports(mediaSdkRestriction) },
  },

  {
    files: ['src/config/**/*.ts'],
    rules: { 'no-restricted-properties': 'off' },
  },
]);
