# Design tokens: Studio Booking

Machine-readable twin: `prototype/tokens.css` (one block per direction: `[data-direction="a|b|c"]`, plus `[data-app="office"]`). The chosen direction's block becomes the app's `styles/_theme.scss`; the implementation uses tokens only (angular-expertise: no hex in components). Contrast ratios were **calculated by hand with the WCAG relative-luminance formula** ⚠️ and must be re-verified with axe and a contrast tool when built.

## 1. Shared scales (all directions)
| Token | Value | Notes |
|---|---|---|
| Spacing `--s-1..9` | 4, 8, 12, 16, 24, 32, 48, 64, 96 px | 4 px base on an 8 px rhythm |
| Hit area `--hit` | 44 px | WCAG 2.5.8 needs 24 px; 44 px for touch |
| Focus ring | 3 px solid, offset 3 px (public) / 2 px (office), colour `--c-focus` | WCAG 2.4.7, 2.4.11, 1.4.11 (≥ 3:1 vs adjacent colours) |
| Measure `--measure` | 66ch | |
| Page max width | 1120 px public; 1440 px back office | ux-patterns anti-generic rule |
| Motion | fast 120 ms, base 220 ms, slow 400 ms, ease-out `cubic-bezier(.22,.61,.36,1)` | NN/g 100 to 500 ms; all disabled under `prefers-reduced-motion` |
| Breakpoints | handset < 600, tablet 600 to 859, desktop ≥ 860 (prototype uses 860 as the single switch point) | |
| Type scale (public) | body 16/24, small 14/20, lead 19/28, h3 24/28, h2 28 to 32, h1 clamp(36px, 5vw, 64px); label caps 13 px, tracking 0.1em | Body ≥ 15 px |

## 2. Direction A: "Paper & Slip" (recommended)
| Role | Token | Value | Contrast (hand-calculated) |
|---|---|---|---|
| Page | `--c-bg` | #F4EDE1 | |
| Surface | `--c-surface` | #FBF7F0 | |
| Surface 2 | `--c-surface-2` | #EADFCC | |
| Ink | `--c-ink` | #2B221C | 13.6:1 on bg |
| Muted ink | `--c-ink-muted` | #5E5148 | 6.6:1 on bg |
| Accent / primary button fill | `--c-accent` | #A8452A | 5.1:1 on bg; white on it 5.9:1 |
| Accent soft | `--c-accent-soft` | #E9C9B8 | decorative |
| Input border | `--c-border-input` | #7C6E60 | 4.2:1 on bg (needs 3:1) |
| Hairline | `--c-line` | #D3C5AE | decorative only |
| Success | `--c-ok` / bg `--c-ok-bg` | #2F5D3A / #DCE8D8 | 6.6:1 on bg; check on ok-bg (≈ 5.4:1 ⚠️) |
| Warning | `--c-warn` / bg | #7A5200 / #F2E3BE | 6.0:1 on bg; ≈ 4.9:1 on warn-bg ⚠️ |
| Error | `--c-err` / bg | #A32A1E / #F3D6CF | 6.2:1 on bg; ≈ 5.1:1 on err-bg ⚠️ |
| Focus | `--c-focus` | #1F3A5F | > 9:1 on bg |
Fonts: Fraunces 600 (display), Instrument Sans 400/600/700 (body); all fonts in this file are SIL OFL 1.1, self-hosted as woff2 in `prototype/fonts/<family>/` with the LICENSE beside them and loaded by `@font-face` (relative URL, `font-display: swap`) at the top of `prototype/tokens.css`. Radius: 2, 4 px, pill for chips. Signature tokens: `--texture` speckle (radial dots at 7% ink), seat ring 14 px with 2 px ink border.

## 3. Direction B: "Test Tiles"
Bone #F1EEE6 · surface #FFFFFF · ink #112A46 (12.5:1) · muted #4B5A6B (6.1:1) · action cobalt #2F5DA8 (5.6:1 on bg, white 6.5:1) · input border #6B7A8C (3.8:1) · ok #1F6B4B · warn #7A5200 · err #B3261E · focus #112A46. Glaze set (decorative, never status): celadon #9CC5B0 (ink on it 7.6:1), shino #E8B48A (7.9:1), cobalt #2F5DA8 (white on it 6.5:1), ash #D9D2BE. Fonts: Archivo 800 (display, caps) / 400 / 700. Radius 0. Borders 3 px ink.

## 4. Direction C: "Ash & Ember"
Ash #1C1917 · surface #292420 · text #F2EBE0 (14.6:1) · muted #B8AB9B (7.8:1 on bg, 6.8:1 on surface) · ember #E8793F (6.0:1 on bg; button text #1C1917 on ember 6.0:1) · input border #8A7E70 (4.4:1) · ok #8FCB9B · warn #E6C46A · err #FF8A7A (6.7:1 on surface) · focus #FFD28A. Fonts: DM Serif Display 400, DM Sans, DM Mono. Radius 2, 6 px. Form controls declare `color-scheme: dark`.

## 5. Back office (follows A, Material 3 mapping)
The app builds the theme with `mat.theme()` from a primary seed of #A8452A (terracotta), neutral from paper-brown, tertiary #1F3A5F, error #A32A1E; the table gives the intended system values. Never ship the default violet/azure palettes. Components use `--mat-sys-*` only (template `app-shell.scss` already does).
| Material system token | Value | Used for |
|---|---|---|
| `--mat-sys-primary` / `-on-primary` | #A8452A / #FFFFFF | filled button, selected tab, links |
| `--mat-sys-primary-container` / `-on-` | #F1D9CB / #3E1409 | selected states, focus tint |
| `--mat-sys-secondary-container` / `-on-` | #EADFCC / #2B221C | active side-nav item, segmented control selected |
| `--mat-sys-tertiary` | #1F3A5F | focus ring, info banners |
| `--mat-sys-error` / `-container` | #A32A1E / #F3D6CF | errors, destructive |
| `--mat-sys-surface` / `-on-surface` | #FBF7F0 / #2B221C | pages, tables |
| `--mat-sys-surface-container-low / -container / -high` | #F6F0E4 / #F0E8D8 / #EADFCC | side nav, table header, hover |
| `--mat-sys-on-surface-variant` | #5E5148 | secondary text (≈ 6.2:1 on surface ⚠️) |
| `--mat-sys-outline` / `-outline-variant` | #7C6E60 / #D3C5AE | field borders (3:1+) / dividers |
| `--mat-sys-inverse-surface` | #2B221C | toolbar |
Density: table rows 56 px (header 48 px), form fields 48 px, buttons 40 px visual with 48 px target via padding (density -1 in M3 terms; do not go denser: users are non-technical staff, PA-02). Shape: buttons full, chips 8 px, cards and tables 12 px, fields 4 px. Typography: Instrument Sans body and labels, Fraunces for page titles only (one h1 per page, 28 px).
Status chips (office and public): text + glyph + colour: Scheduled `• ok`, Full `● warn`, Cancelled `× neutral`, Booked `• ok`, Waitlist `● warn`, Attended `• ok`, No-show `● err`, Invited `● warn`, Active `• ok`, Deactivated `× neutral`.

## 6. Accessibility reminders encoded in tokens
Error and warning text is never lighter than the 4.5:1 line on its own background; placeholder text is not used as a label; disabled buttons keep 3:1 border and an adjacent text reason; touch targets 44 px; text can resize to 200% (rem units) and reflow at 320 px (1.4.10).
