// Generates the typed API client from the contract (ADR-010). Never edit src/app/api by hand.
import { defineConfig } from '@hey-api/openapi-ts';

export default defineConfig({
  input: '../docs/design/api/openapi.yaml',
  // entryFile: false keeps api/ barrel-less so Sheriff treats every generated file as public.
  output: { path: 'src/app/api', format: 'prettier', entryFile: false },
  plugins: [
    '@hey-api/typescript',
    '@hey-api/client-angular',
    { name: '@hey-api/sdk' },
    // httpResource wrappers: use ONLY for GET operations (enforced by test:arch).
    { name: '@angular/common', httpRequests: true, httpResources: true },
  ],
});
