# Accessibility testing

Sources: playwright.dev, Accessibility testing (`@axe-core/playwright`) · Deque axe-core rule tags (wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa) · W3C WCAG 2.2 · Angular official best practices ("MUST pass all AXE checks") · `ux-expertise/references/accessibility.md`.

## 1. Automated (every page state visited)
```ts
// fixtures/axe.ts
export const test = base.extend<{ makeAxeBuilder: () => AxeBuilder }>({
  makeAxeBuilder: async ({ page }, use) => {
    await use(() => new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']));
  },
});
// in a spec, after the state is rendered (assert visible first):
const results = await makeAxeBuilder().analyze();
await testInfo.attach('axe', { body: JSON.stringify(results.violations, null, 2), contentType: 'application/json' });
expect(results.violations).toEqual([]);
```
- **Gate:** zero WCAG A/AA violations of any impact (stricter than "serious/critical only", aligned with Angular's guidance). `best-practice` rules are reported only.
- Scan states, not just pages: empty, populated, error, form with validation errors shown, open dialog, open menu, dark theme, compact viewport.
- `exclude()`/`disableRules()` only with a waiver naming the rule, element, reason and expiry. Never for app-owned components.

## 2. Manual checks automation can't do (every slice with UI changes + release)
Use `core/templates/qa/manual-a11y-checklist.md`. It covers the WCAG 2.2 additions at A/AA (W3C, "What's New in WCAG 2.2"): **2.4.11 Focus Not Obscured (Minimum)**, **2.5.7 Dragging Movements**, **2.5.8 Target Size (Minimum)**, **3.2.6 Consistent Help**, **3.3.7 Redundant Entry**, **3.3.8 Accessible Authentication (Minimum)**; 4.1.1 Parsing is obsolete in 2.2. At release, structure the evaluation with **WCAG-EM** (W3C): define scope → explore → select a structured + random sample → evaluate → report.

Automated scans catch only part of WCAG issues (Playwright docs). Per release, for the top 5 journeys:
1. **Keyboard only:** every action reachable, logical order, visible focus never hidden behind sticky bars (2.4.11), no traps, Esc closes overlays, focus returns to the trigger.
2. **Screen reader smoke** (VoiceOver on macOS + Safari/Chrome): page title and `h1` announced on navigation, form errors announced, live-region announcements for saves and result counts, table headers read.
3. **Zoom and reflow:** 200% zoom and 320 px width without loss (1.4.4, 1.4.10).
4. **Target size:** row actions and icon buttons ≥ 24 px (2.5.8).
5. **Colour:** status and charts understandable in greyscale (1.4.1).
Record the results in the release QA report with pass/fail per check.

## 3. Playwright helpers for keyboard checks
`await page.keyboard.press('Tab')` then `await expect(page.getByRole('button', { name: 'Create ticket' })).toBeFocused()`. Assert the focus after dialogs close and after navigation (`h1` focused).
