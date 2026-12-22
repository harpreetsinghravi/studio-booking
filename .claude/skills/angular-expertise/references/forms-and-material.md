# Forms: Signal Forms with Angular Material

Sources: official signal-forms.md (read it in full before writing a form, especially "Common Pitfalls" and "Recovering from Build Errors") · angular.dev/guide/forms/signals/validation · .../form-submission · angular.dev/api/forms/signals/FormField (stable since v22.0).

## 1. Decision
Signal Forms for all new forms (Angular's v22 recommendation). Reasons: signal-native (no manual change-detection plumbing in zoneless apps; Reactive Forms don't schedule change detection on their own there), type-safe field access, and schema-based validation that mirrors the backend's Bean Validation.

## 2. Core pattern
```ts
readonly model = signal<CreateTicket>({ title: '', description: '', priority: 'MEDIUM' });
readonly ticketForm = form(this.model, (p) => {
  required(p.title, { message: 'Enter a title' });
  maxLength(p.title, 120, { message: 'Title must be 120 characters or fewer' });
  required(p.description, { message: 'Describe the problem' });
});

async save() {
  await submit(this.ticketForm, async (f) => {
    try {
      await this.store.create(f().value());
    } catch (e) {
      return problemToFieldErrors(e, f);   // maps ProblemDetail.errors[] → [{kind, message, fieldTree}]
    }
    return undefined;
  });
}
```
- Bind with `[formField]="ticketForm.title"`. Read state via `ticketForm.title().errors()`, `.touched()`, `.invalid()`, `.pending()`. Read form state via `ticketForm().submitting()`.
- Error timing (ux-expertise forms-and-errors §2): format/range errors after blur **once the field has a value**; required errors only after a submit attempt; errors clear on each keystroke once valid. `shared/util/field-errors.ts` (`FieldErrors`) implements this from `touched()`, the value and a form-level `submitAttempted` signal, for both the `mat-error` text and Material's error colouring (§3).
- The submit button is disabled while `submitting()`. Don't disable it for invalid forms: let `submit()` reveal the errors (better accessibility and discoverability). On a failed submit: render `app-error-summary` (links to fields), focus it, and prefix `document.title` with "Error: " (GOV.UK pattern).
- Server errors returned from the submit action attach to fields and clear when the user edits that field.
- Paths are NOT signals (official pitfall). Use `valueOf(path)` inside schema rules.

## 3. Material integration (spike passed 2026-12-20, Angular/Material 22.3.4)
The `FormField` directive supports native `input`/`textarea`, custom `FormValueControl`/`FormCheckboxControl` controls, and `ControlValueAccessor` components "for backwards compatibility" (it provides an interop `NgControl`). The official docs don't cover `mat-form-field` with Signal Forms, so the factory proved it with tests in the template:

| Control | Result | Evidence (template `frontend/src/app/`) |
|---|---|---|
| `matInput` in `mat-form-field` | ✅ value both ways, `required` reaches the input, `mat-error`, error colouring, `aria-describedby` → error | `features/auth/login-page.spec.ts` |
| `mat-select multiple` | ✅ both ways. Value order follows option order, not click order | `features/users/user-edit-page.spec.ts` |
| `mat-datepicker` (native adapter) | ✅ parse → `Date`, touched on blur, error state | `shared/util/material-interop.spec.ts` |
| `mat-checkbox`, `mat-slide-toggle` | ✅ both ways | same |
| `mat-autocomplete` | ✅ typed text and selected option reach the model | same |
| `mat-radio-group` | ✅ both ways | same |
| `disabled()` schema rule | ✅ disables the Material control | same |
| `readonly()` schema rule | ⚠️ not tested yet | — |
| axe / screen reader | ⚠️ covered by G7 E2E (axe) and manual checks, not unit tests | `e2e/` |

How it's used (decided by the spike):
- **Write `mat-form-field` directly in page templates.** Don't build an `app-form-field` wrapper: `mat-form-field` finds its control through a content query, and that doesn't see controls projected through another component.
- **Error timing:** `mat-form-field` colours errors through `ErrorStateMatcher`, not Signal Forms state. Bind `[errorStateMatcher]="errors.matcher(f.x)"` and render `<mat-error>{{ errors.message(f.x) }}</mat-error>` from `shared/util/field-errors.ts` (`FieldErrors`). Colour and text then follow the same NN/g timing (format errors on blur once there's a value, required errors on submit).
- **ARIA:** Material omits `aria-invalid` on empty required inputs by design (`required` already conveys it). The error is still linked through `aria-describedby`, and the error summary lists it. Test the link, not `aria-invalid`.
- `material-interop.spec.ts` is a regression test: run it on every Angular/Material upgrade. If a control breaks, build a thin UI-kit `FormValueControl` wrapper (the documented, preferred path). Use the Reactive Forms compat layer only as a last resort, recorded in an ADR.

## 4. Validation parity with the backend
Client rules mirror the OpenAPI constraints (`required`, `maxLength`, `pattern`, `minimum`/`maximum`). The server remains authoritative. Async uniqueness checks use `validateHttp` with debounce, and only where the spec requires immediate feedback.

## 5. UX rules for forms (with the UX pack)
Labels always visible (no placeholder-as-label) · hints for format · errors say how to fix · logical tab order · error summary focused after a failed submit (links jump to fields) · unsaved-changes guard on edit pages · destructive actions confirmed.
