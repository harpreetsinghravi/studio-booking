# Design open issues

Carried into the build from the A2 design review (`.factory/reports/design-critic-A2.md`). The prototypes are frozen at A2; each item is fixed in the Angular build in the slice named, and checked by the slice's design/a11y review.

| ID | Source | Issue | Fix in the build | Slice |
|---|---|---|---|---|
| DI-01 | critic r1 #16 | Office class-form prototype shows editing a class that already started (contradicts AC-12.4) | Build follows AC-12.4: no edit after start (spec is correct; prototype sample only) | 1b |
| DI-02 | critic r1 | Header "Sign in" label sits at the top of its box | Centre button labels (inline-flex, align-items:center) | 1a |
| DI-03 | critic r1 new (C only, major) | Direction C: seat number only inside the aria-hidden ring (WCAG 1.3.1) | If C is chosen: number in visible/SR text; blocker for slice 1 review | 1a |
| DI-04 | critic r1 new | Back office has no Sign out in toolbar/drawer (navigation.md:43) | Add Sign out to the office toolbar and mobile drawer | 0b |
| DI-05 | critic r1 new | Direction B display type (Archivo 800, tight tracking) swallows word spaces | If B is chosen: loosen word-spacing in the display style | 1a |
| DI-06 | critic r1 new | Office roster desktop: disabled actions and reason line misaligned with header | Align with page header | 2c |
| DI-07 | critic r1 new | Class page jump link "Book a seat: 3 left, $45" duplicates the real button's words | Label "Seats and booking: 3 left, $45" | 1a |
| DI-08 | critic r1 new | Account menu must close on outside click and focus loss (prototype nav.js doesn't) | Implement in the Angular menu (Material menu does this) | 2a |
| DI-09 | critic r1 new | Footer phone number breaks at the hyphen | `white-space: nowrap` on phone numbers | 1a |
| DI-10 | critic r1 #18 | A and C share a serif + italic-accent hero; C reuses A's row layout | Only if C or a hybrid is chosen: give the hero the signature motif | 1a |
| DI-11 | architect P7 | Emailed-link tokens in the URL fragment (`#token=`), routes under `/office/*`, `?return=` | Already in navigation.md and architecture.md; check in review | 0a |
| DI-12 | architect P7 | Expired staff invite: no "Send a new link"; deactivate and re-invite | No new story; user guide explains it | 0b |
