/** @type {import('ts-jest').JestConfigWithTsJest} */
export default {
  preset: 'ts-jest/presets/default-esm',
  testEnvironment: 'node',
  extensionsToTreatAsEsm: ['.ts'],
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        useESM: true,
      },
    ],
  },
  moduleNameMapper: {
    // Resolve sibling workspaces to their TS SOURCE so ts-jest transforms them
    // (same pattern as the engine's jest config).
    '^@cardinal/protocol$': '<rootDir>/../protocol/src/index.ts',
    '^@cardinal/engine$': '<rootDir>/../engine/src/index.ts',
    '^@cardinal/engine/(.*)\\.js$': '<rootDir>/../engine/src/$1',
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
};
