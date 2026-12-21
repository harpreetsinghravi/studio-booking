---
name: angular-expertise
description: Factory expertise pack for Angular 22 frontends, layered on the official angular-developer skill. Factory decisions and overrides (Signal Forms, httpResource reads / HttpClient mutations, @Service, OnPush default, intent naming, Sheriff + arch-spec boundaries), Material 3 theming, accessibility, testing, performance and security rules, and outdated patterns to avoid. Load for any Angular design, implementation or review.
user-invocable: false
---

# Angular expertise pack (v0.1, 2026-12-19), pinned to Angular 22.x, Material 22.x, TypeScript 6.0

## How this pack is layered
1. **Official Angular guidance is the base:** the `angular-developer` skill (vendored from angular/skills, MIT, Google) and `https://angular.dev`. Use its references for API details. Its "Common Pitfalls" and "Recovering from Build Errors" sections in `references/signal-forms.md` are mandatory reading before writing forms.
2. **This pack adds factory decisions, expert architecture practice and overrides.** Where they conflict, this pack wins for factory apps (each override states why).
3. **Verify before use:** if unsure that an API exists in Angular 22, check angular.dev (or the API reference page) before writing it. Never invent APIs.

Deeper references:
- [architecture.md](references/architecture.md): structure, naming, building blocks, boundaries (Sheriff + arch spec)
- [data-and-http.md](references/data-and-http.md): httpResource vs HttpClient, generated client, errors, URL state
- [forms-and-material.md](references/forms-and-material.md): Signal Forms with Material, validation, server errors
- [ui-theming-a11y.md](references/ui-theming-a11y.md): Material 3 theming, tokens, density, Angular Aria, accessibility
- [quality.md](references/quality.md): testing, performance, security

## Factory decisions (v22)
| Topic | Decision | Source |
|---|---|---|
| Components | Standalone (don't write `standalone: true`). **OnPush is the v22 default**, so don't set it. Never use the `Eager` strategy in app code | angular.dev best practices; Angular 22 release notes |
| Change detection | Zoneless (default since v21). No `zone.js` polyfill | angular.dev/guide/zoneless |
| Services | New singletons use `@Service()` (v22) with `inject()`. No constructor injection | angular.dev best practices v22 |
| State | Signals: `signal`, `computed`, `linkedSignal`. Reads via `httpResource`/`resource`. Effects only for side effects at the edges (see official effects.md) | official skill |
| Forms | **Signal Forms** (`@angular/forms/signals`) for all new forms. See forms-and-material.md for Material integration, which must pass the Phase 1 spike | angular.dev best practices v22; official skill |
| HTTP | `provideHttpClient(withInterceptors([...]))`. **Fetch is the default backend in v22: don't call `withFetch()` (deprecated).** Reads use `httpResource`, mutations use `HttpClient` (docs: avoid httpResource for POST/PUT) | Angular 22 release notes; angular.dev/guide/http/http-resource |
| Templates | `@if/@for/@switch`, `@defer` for heavy widgets, `[class.x]`/`[style.x]` (no ngClass/ngStyle), no `CommonModule`, no `@HostBinding`/`@HostListener` (use `host: {}`), no expensive work in templates | angular.dev best practices |
| Naming | Angular v20+ "Intent over Role": `ticket-list-page.ts` → `class TicketListPage`. No `.component.ts` suffix. Models keep `.model.ts`. Building-block suffixes per architecture.md | official naming-conventions.md; Steyer (tsarch) |
| Architecture | Feature slicing + Sheriff module boundaries + building-block rules in `arch/architecture.spec.ts` (tsarch-style, dependency-free), run in lint/tests and the Stop hook | Manfred Steyer, angulararchitects.io (2025–2026) |
| Styling | SCSS + Material 3 `mat.theme` + `--mat-sys-*` tokens. No hard-coded colours. No `::ng-deep` | Angular Material theming guide |
| Accessibility | Must pass axe and meet WCAG 2.2 AA. Material first, `@angular/aria` for custom widgets, native elements for simple controls | angular.dev best practices; Aria overview |
| Testing | Vitest (CLI default), zoneless TestBed, `await fixture.whenStable()`, component harnesses, `HttpTestingController` | official testing references |
| Rendering | CSR only (authenticated business apps). No SSR in the MVP | factory decision |

## Outdated patterns that count as defects
NgModules · `standalone: true` · explicit `ChangeDetectionStrategy.OnPush` · `zone.js` / `NgZone.onStable` · `@Input()`/`@Output()` decorators · `*ngIf`/`*ngFor` · `ngClass`/`ngStyle` · `CommonModule` imports · constructor injection · `@Injectable({providedIn:'root'})` for new singletons · `withFetch()` · Template-driven or Reactive forms in new code (unless the spike fallback applies) · `BehaviorSubject` stores where signals suffice · manual `subscribe()` in components without `takeUntilDestroyed` · Karma/Jasmine · `@HostBinding`/`@HostListener` · `signal.mutate`.

## Senior-level expectations (do these unasked)
Every async view handles loading / empty / error / populated · every form handles server errors per field · keyboard-only operation works · focus moves sensibly after navigation and dialogs · no layout shift on load · route titles set · bundle budgets respected · no console errors · user-facing strings are clear and specific.
