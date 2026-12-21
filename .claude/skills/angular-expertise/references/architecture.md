# Angular architecture (factory standard)

Sources: Angular style guide v22 (angular.dev/style-guide) · official naming-conventions reference · Manfred Steyer, "Modern Architectures with Angular, Part 1: Strategic Design with Sheriff" and "Architecture Beyond Layers: tsarch for AI Coding Agents" (angulararchitects.io, 2026-06-08).

## 1. Structure
```
src/app/
  app.config.ts  app.routes.ts  app.ts
  core/                 # app-wide singletons: auth/, http/, error/, layout/, notifications/
  shared/ui/            # factory UI kit: presentational only, zero business logic
  shared/util/          # pure functions (formatters, validators). No Angular DI
  api/                  # GENERATED OpenAPI client. Never edit
  features/<domain>/    # one folder per business domain (e.g., tickets/)
    <domain>.routes.ts
    <name>-page.ts      # routed smart component(s)
    <name>-store.ts     # signal store for the feature
    <name>-coordinator.ts  # only when one page must combine several stores
    components/         # dumb (presentational) components, no suffix
    <name>.model.ts     # view models, if different from API types
```
The style guide says organise by feature, not by type. Keep tests next to code (`*.spec.ts`). Use one concept per file.

## 2. Building blocks and suffixes (enforced by `arch/architecture.spec.ts`)
| Building block | Suffix | Responsibility | May depend on |
|---|---|---|---|
| Page (smart, routed) | `-page.ts` | Reads store signals, handles routing/query params, composes dumb components | stores, coordinators, shared/ui, shared/util |
| Store | `-store.ts` | Feature state as signals, `httpResource` reads, mutation methods via the API client | api/, core (error, notifications), shared/util. **Not other stores** |
| Coordinator | `-coordinator.ts` | Combines several stores for one page (avoids store-to-store cycles) | stores |
| Dumb component | (none) in `components/` | `input()`/`output()`/`model()` only, no injected data services | shared/ui, shared/util |
| Client | `api/` (generated) | HTTP calls only | HttpClient |

Rules (from Steyer's tsarch article, adapted; the factory runs them as its own dependency-free Vitest spec, see §4):
- Only stores (and coordinators via stores) access `api/`.
- Only pages and coordinators access stores. Dumb components never inject stores.
- Stores never import other stores.
- Dumb components never import pages.

## 3. Module boundaries (enforced by Sheriff, `sheriff.config.ts`)
Barrel-less modules (`enableBarrelLess`): every file in a module is public except those under `internal/`. Feature folders have no `index.ts`.
| Module | Tags | Can depend on |
|---|---|---|
| `features/<x>` | `type:feature`, `domain:<x>` | `type:core`, `type:ui`, `type:util`, `type:api`. Never another `domain:*` |
| `core` | `type:core` | `type:ui`, `type:util`, `type:api` |
| `shared/ui/<component>` | `type:ui` | `type:ui`, `type:util` |
| `shared/util` | `type:util` | nothing |
| `api` (generated) | `type:api` | nothing |
| root (`app.*.ts`, `main.ts`) | `root` | everything |

Sheriff checks *every* tag of a module, so a `domain:*` rule must also allow the non-domain tags: `({ from, to }) => !to.startsWith('domain:') || from === to`. Features never import other features: shared capability moves to `shared/` or `core/`. Shared types used by both `ui` and `util` live in `util`.

Generated client: Hey API runs with `output.entryFile: false`. Import from `api/types.gen`, `api/sdk.gen`, `api/@angular/common.gen` and `api/client.gen`. Sheriff's `barrelFileName` is set to an unused name, so the generated `api/client/index.ts` isn't treated as a separate module.

## 4. Enforcement for agents
- `npm run lint` (Sheriff rules `dependency-rule` + `encapsulation`) and `npm run test:arch` (`arch/architecture.spec.ts`, Vitest node environment) run in gate G2 **and in a Stop hook for the frontend-dev agent**. Both print `source -> target` violations so the agent can fix them before finishing (Steyer's "architecture as executable contract").
- `arch/architecture.spec.ts` checks: features ↛ features, shared ↛ core/features, core ↛ features, only `*-store.ts` (plus core http and `app.config.ts`) import the generated API at runtime (type-only imports allowed everywhere), `components/` never import stores, stores never import stores, and `*Resource` wrappers are used only for GET operations (ADR-010).
- Each rule was proven by planting a violation and seeing it fail (2026-12-20).
- **Why not the tsarch package:** tsarch 5.4.1 (last published 2024-12) depends on TypeScript ^3.8 and the `fs`/`path` npm placeholder packages. A ~100-line import-graph spec has no dependency or supply-chain risk and gives clearer messages. Sheriff 0.20.1 (2026-11) supports TypeScript <7 and ESLint 8–10 (verified 2026-12-20).
- The same rules are written here so agents avoid violations up front.

## 5. Routing
- `app.routes.ts` lazy-loads each feature (`loadChildren`). Feature routes are lazy-loaded pages.
- Functional guards: `authGuard`, `roleGuard`. Note v22: `canMatch` takes a 3rd parameter `currentSnapshot`. Guards are UX only; the API enforces access.
- `withComponentInputBinding()` binds route params and query params to page `input()`s. Use it for ids and list filters.
- v22 default `paramsInheritanceStrategy: 'always'`: child routes see parent params. Design route params with that in mind.
- Every route has a `title`.
