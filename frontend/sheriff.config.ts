import { SheriffConfig } from '@softarc/sheriff-core';

/**
 * Module boundaries (angular-expertise/references/architecture.md §3; Steyer/angulararchitects.io).
 * Barrel-less: every file in a module is public except those under `internal/`.
 * Building-block rules (pages, stores, components/) live in arch/architecture.spec.ts.
 */
export const config: SheriffConfig = {
  enableBarrelLess: true,
  // Factory modules never use barrels. Renaming the barrel file stops Sheriff from treating the
  // generated api/client/index.ts as a separate barrel module; it stays part of type:api.
  barrelFileName: 'sheriff-barrel.ts',
  modules: {
    'src/app': {
      api: 'type:api',
      core: 'type:core',
      'shared/ui/<component>': 'type:ui',
      'shared/util': 'type:util',
      'features/<feature>': ['type:feature', 'domain:<feature>'],
    },
  },
  depRules: {
    root: ['type:*'],
    'type:feature': ['type:core', 'type:ui', 'type:util', 'type:api'],
    // Every tag must grant access. A domain may reach any non-domain module and only its own domain.
    'domain:*': ({ from, to }) => !to.startsWith('domain:') || from === to,
    'type:core': ['type:ui', 'type:util', 'type:api'],
    'type:ui': ['type:ui', 'type:util'],
    'type:util': [],
    'type:api': [],
  },
};
