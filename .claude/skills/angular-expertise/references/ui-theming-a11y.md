# UI: Material 3 theming, design tokens, Angular Aria, accessibility

Sources: Angular Material theming guide (angular/components `guides/theming.md`, read 2026-12-19) · angular.dev/guide/aria/overview · angular.dev best practices (accessibility) · official angular-aria.md · W3C WCAG 2.2, ARIA Authoring Practices.

## 1. Theme setup (`styles/_theme.scss`)
```scss
@use '@angular/material' as mat;
@use './palettes' as brand;          // generated: ng generate @angular/material:theme-color

html {
  color-scheme: light dark;          // light-dark() follows the user preference
  @include mat.theme((
    color: (primary: brand.$primary-palette, tertiary: brand.$tertiary-palette),
    typography: (plain-family: 'Inter', brand-family: 'Inter'),   // per app tokens.md
    density: 0,
  ));
}
body { background: var(--mat-sys-surface); color: var(--mat-sys-on-surface); }
```
- `mat.theme` emits `--mat-sys-*` CSS variables. **Custom components use only `--mat-sys-*` tokens** (e.g., `var(--mat-sys-primary)`, `var(--mat-sys-outline-variant)`, `var(--mat-sys-body-medium)`). No hex values in component styles.
- Brand palettes come from the UX `tokens.md` via the `theme-color` schematic. Never ship the default violet/azure prebuilt palettes (part of the "AI-style" ban).
- Component tweaks only via `mat.<component>-overrides(...)` mixins, never by targeting internal classes or using `::ng-deep`.
- Dark mode is supported for free via `light-dark()`. The app offers system/light/dark by setting `color-scheme` on `html`.

## 2. Density
Density accepts 0 to -5. The guide warns that density below 0 can reduce accessibility and discourages it for pop-up contexts (e.g., date picker). Factory rule: global density 0; **-1 or -2 only for data-heavy surfaces** (tables, toolbars, filter bars) scoped to those containers. Never apply it to dialogs, menus or pickers.

## 3. Material vs Angular Aria vs native
| Need | Use |
|---|---|
| Standard controls (buttons, inputs, select, dialog, table, tabs, menu) | Angular Material |
| Custom-styled widget with complex keyboard/ARIA behaviour (combobox, tree, grid, listbox, toolbar) not covered well by Material | `@angular/aria` (headless WAI-ARIA patterns) + our tokens |
| Simple semantics (links, buttons, headings, lists) | Native HTML elements |
Never build keyboard or ARIA behaviour by hand when Aria or Material provides it.

## 4. Accessibility checklist (WCAG 2.2 AA, axe-clean)
- Semantic landmarks (`header`, `nav`, `main`), one `h1` per page, heading levels in order.
- Every control has a visible label. Icon-only buttons have `aria-label`. Tooltips are not the only label.
- Contrast ≥ 4.5:1 text, ≥ 3:1 UI components and focus indicators (check custom tokens).
- Visible focus everywhere. After route navigation, move focus to the page `h1` (or main). Dialogs trap focus and return it on close.
- Status never by colour alone (chip text + icon).
- Async results announced via `LiveAnnouncer` (e.g., "12 tickets loaded", "Ticket saved").
- Tables: real `<table mat-table>` with header cells. Sortable headers expose `aria-sort`.
- Target size ≥ 24×24 px (WCAG 2.2 2.5.8). Respect `prefers-reduced-motion`.
- Forms: errors linked to fields and announced; first invalid field focused after submit.

## 5. Responsive layout
CDK `BreakpointObserver` → signals (`toSignal`). M3 window size classes (see `ux-expertise/references/layout-navigation.md`): compact < 600, medium 600–839, expanded 840–1199, large ≥ 1200. Sidenav `over` on compact, collapsed (icon rail) on medium/expanded, `side` on large. Tables switch to card lists on handset. Use CSS grid/flex with token spacing (4/8 px rhythm). Max content width 1440 px.
