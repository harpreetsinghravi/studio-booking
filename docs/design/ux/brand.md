# Brand and visual directions: Studio Booking (Fig Street Pottery)

Status: for the client's choice at M2 / A2. Author: UX designer, P5, 2026-12-21. Everything here is fictional pilot material (PA-05). Rendered prototypes: `prototype/directions/{a,b,c}/{schedule,class,my-bookings}.html`, screenshots in `screenshots/` (see the status note in the report).

## 1. Brand discovery (no client brand exists; this is the factory's proposal, for the owner to approve, C-01)
| Question | Answer used |
|---|---|
| Who | **Fig Street Pottery**, a small pottery studio in Brooklyn, New York (fictional; 41 Fig Street, Brooklyn, NY 11201; (212) 555-0147; hello@example.com). Two teachers (Mira Chen, Olu Adeyemi). About 15 classes a week, 6 to 8 people each. |
| Story | A neighbourhood studio where adults who have never touched clay make something useful in one evening. Wheel, hand-building, glazing. The studio fires every piece. Beginners are the main customer; "I'm not creative" is the fear to dissolve. |
| Customers | Adults 18+ (RULE: adults only), mostly local, often booking for a friend's birthday or a date night; first-timers worried about being bad at it, about cost, and about being locked in. What reassures them: small groups, "no experience needed", price stated, free to cancel until 24 h before, one person to call. |
| Personality | Warm, hands-on, unfussy, quietly funny, honest about difficulty. |
| Anti-words | Premium, curated, artisanal-luxury, zen, "journey", "unleash your creativity", wellness-spa, startup-friendly, playful-childish. |
| References loved / disliked | See moodboard. Loved: the honesty of a glaze-test tile, kiln logbooks, ceramics studio price lists. Disliked: Instagram-pastel "aesthetic" studios, booking-platform widgets that look the same for yoga and pottery. |
| Existing identity | None. Name, wordmark (CSS ring mark), colours are proposals. |
| Photography reality | None (PA-05). The design must carry itself with type, colour, texture and CSS/SVG form. No stock photos, no AI-generated people. Later, real studio photos can be added without a redesign (every layout has room for a "picture slot" that is optional). |

## 2. Design principles
1. **Show the clay, not the stock photo: the studio's own materials are the imagery.** Throwing rings, glaze colours, speckle, a bowl seen from above. Drawn in CSS/SVG. Rules out stock photography, AI imagery of people, decorative blobs and gradients.
2. **Seats are the product: the number of seats left is always the loudest data on a class.** Rules out burying availability behind a click, hover-only status, and booking-platform clutter around it. Every seat count is also plain text.
3. **Nothing about the rules is a surprise: price, "paid at the studio", the cancel-by time and the waitlist cut-off are on the page before the button.** Rules out fine print, scarcity theatre ("only 1 left!!"), and dark patterns.
4. **Plain where it matters, craft where it is free to be.** Schedule, booking, cancellation, account and forms are plain, fast and conventional (NN/g luxury lesson). Expression lives in the intro, type, colour, the seat motif and the empty/confirmation moments. Rules out scroll effects, hidden navigation, cryptic labels.
5. **Imperfect on purpose, never sloppy.** One slightly hand-made detail per page (a wobbling ring, a drip edge, a throwing-line band) inside a very orderly grid. Rules out both polished-corporate and fake-rustic (distressed textures, handwriting fonts).

## 3. Tone of voice (NN/g four dimensions, Moran 2016)
| Dimension | Position |
|---|---|
| Formal ↔ casual | Casual-leaning (3 of 5 towards casual): contractions, "you", short sentences |
| Serious ↔ funny | Lightly funny in marketing space only; fully serious in errors, cancellations and legal |
| Respectful ↔ irreverent | Respectful. Never makes the beginner feel stupid |
| Matter-of-fact ↔ enthusiastic | Matter-of-fact with warmth: "Book a seat. Pay when you arrive." |

Tone words: **plain, warm, specific, dry-humoured.** Anti-tone: breathless, precious, salesy, jargon ("slot", "session", "experience"), blame ("You failed to..."). Rules: conclusion first; say the time with its zone ("6:30 PM EST"); say what happens next; errors say what to do and give the phone number when the app cannot help. Microcopy examples: "3 seats left", "Full. Join the waitlist and we'll email you if a seat comes free.", "Too late to cancel online. Please call the studio on (212) 555-0147." Time-rule copy catalogue is in `pages/SCR-02-class-details.md` and `pages/SCR-08-my-bookings.md`.

## 4. Moodboard (described; nothing copied)
Intent taken from each; no image is reproduced.
- **Glaze-test tiles** in a studio: small ceramic squares in a grid with a drip of glaze and a stamped code. Taken: a grid of honest small units, colour as information, a dripped edge. (Direction B.)
- **Kiln firing logbook / studio price list pinned to a wall**: ruled columns, dates in a mono face, handwritten corrections. Taken: tabular honesty, rule lines, date-first rows. (Directions A and C.)
- **Throwing rings** on the inside of a thrown cylinder: parallel ridges. Taken: horizontal line texture as a divider and a band. (A, C.)
- **A bowl seen from above**: concentric circles. Taken: the seat motif (a row of small rings / a ring gauge). (A, C.)
- **Mid-century ceramics catalogue and Edith Heath-style tableware, speckled stoneware**: warm off-white, iron speckle, deep terracotta, restrained serif. Taken: warmth with restraint. (A.)
- **Ash-glaze and tenmoku (iron-black) pottery**: near-black ground, ember orange, a single bright accent. Taken: the dark, dramatic direction. (C.)
- **Printed bus timetables / departure boards**: time first, scannable rows. Taken: schedule as a timetable (all directions).
- Disliked: pastel boho "pottery aesthetic", gradient SaaS landing pages, booking widgets with generic hero, lists of cards with big rounded corners.

## 5. Research notes (domain patterns, from general knowledge of leading class-booking products) ⚠️ not re-verified this session
Products considered: Mindbody consumer app and class widgets, Momence and Acuity class pages, ClassPass, Eventbrite, and pottery-studio sites using them. Patterns taken, visuals never: (1) schedule as a date-grouped list with time, teacher, spots left and one action per row; (2) "Full" rows keep the same position and swap the action to "Join waitlist"; (3) cancel-by policy stated before payment/booking; (4) "my bookings" splits upcoming from past; (5) staff roster with attendance marks inline. Patterns avoided: calendar-grid-only views (poor on handset and screen readers), spot counts that appear only after login, modal-heavy booking. WebFetch verification of the specific products is an open follow-up (no fetches were made).

## 6. The three directions
All three share the same information design (it is protected by principle 4): same IA, same fields, same copy, same states. They differ in type, colour, texture, layout rhythm, motion character and signature element. Each is rendered for schedule, class details and My bookings, desktop and mobile.

### Direction A: "Paper & Slip" (recommended)
- **Idea.** The schedule is a printed timetable set on warm paper: big date numerals, hairline rules, terracotta ink. The studio's clay shows up in the speckle texture and a drawn vessel with throwing rings.
- **Type.** Display **Fraunces** (variable serif, 600, soft, slightly quirky; SIL OFL 1.1, verified from the LICENSE file bundled with the font files). Body **Instrument Sans** (SIL OFL 1.1, verified the same way). Two families. Body 16 to 18 px, leading 1.5, measure ≤ 66 ch, caps labels tracked 10%. The prototype renders in these real typefaces: self-hosted woff2 in `prototype/fonts/` (source: Fontsource npm packages, 2026-12-21), loaded by `@font-face` with `font-display: swap`; production self-hosts the same files (NFR-15, HC-6).
- **Colour.** Paper `#F4EDE1`, ink `#2B221C`, terracotta `#A8452A` (accent and primary button), slip white `#FBF7F0`, biscuit `#EADFCC`; focus ring blue `#1F3A5F`. Contrast table in `tokens.md`.
- **Layout.** Left-aligned, asymmetric intro (text left, vessel drawing right), then a ruled timetable grouped by week: date numeral | title and teacher | seat rings and count | action. Class page: reading column + sticky booking card with a hard offset shadow in `accent-soft`. 8 px rhythm; max width 1120 px.
- **Signature.** The **seat rings**: one small ring per seat, filled when taken (bowls seen from above), always with the text "3 seats left" beside it. Also the ring wordmark.
- **Motion.** Calm: 120 to 220 ms ease-out colour and underline transitions; seat rings fill once on first paint (reduced-motion: no animation). No scroll effects.
- **Staff continuity.** Back office uses the same palette and Fraunces for page titles only; the Material 3 mapping is direct.

### Direction B: "Test Tiles"
- **Idea.** Every class is a glaze-test tile: a coloured glaze block with a dripped edge, a big stamped day number, hard ink borders. Bold, graphic, a little cheeky; a studio you would take friends to.
- **Type.** **Archivo** at weights 800 (uppercase display, tight) and 400/700 (body); one family, two voices (SIL OFL 1.1, verified from the bundled LICENSE file; self-hosted woff2, Fontsource, 2026-12-21).
- **Colour.** Bone `#F1EEE6`, deep ink-blue `#112A46`, cobalt `#2F5DA8` (action), glaze set: celadon `#9CC5B0`, shino `#E8B48A`, cobalt, ash `#D9D2BE`. Square corners.
- **Layout.** 3-column tile grid (2 on tablet, 1 on handset), thick 3 px borders, uppercase headings, large numerals. Class page: sheet with glaze header. Colour is decorative and rotates by position, never carries status.
- **Signature.** The **drip edge** (CSS clip-path) on every glaze block; tile numbers stamped with an impressed text-shadow.
- **Motion.** Snappy 120 ms; tiles lift 2 px on hover (disabled with reduced motion).
- **Trade-off.** Strongest personality and most "ownable" in a screenshot, but the grid is less scannable by time than a list, and uppercase headings need care for long class titles.

### Direction C: "Ash & Ember"
- **Idea.** An evening kiln-room: near-black ground, ember orange accent, large high-contrast serif. A kiln-log timetable with a **ring gauge** per class. Moody and grown-up; for date-night and "adults making things after work".
- **Type.** Display **DM Serif Display** (SIL OFL 1.1), body **DM Sans** and data/time in **DM Mono** (both SIL OFL 1.1), three faces from one family tree. All three verified from the bundled LICENSE files; self-hosted woff2, Fontsource, 2026-12-21.
- **Colour.** Ash-black `#1C1917`, bone text `#F2EBE0`, muted `#B8AB9B`, ember `#E8793F` (dark text on ember buttons), surface `#292420`; error and success lightened for dark ground.
- **Layout.** Wide log rows (time in mono | title | ring gauge | action) between a throwing-lines band and the footer; huge headline left. Dark mode is the only theme for the public site (no toggle) and the browser's colour-scheme is declared `dark` for form controls.
- **Signature.** The **ring gauge**: a conic ring showing how full the class is with the seats-left number in the centre, plus the throwing-lines band.
- **Motion.** Slow, 400 ms ease-out fades on first paint, gauge sweeps once.
- **Trade-off.** Most dramatic; dark UI needs more care for long reading and printing; harder to match with a light Material back office (back office would stay light, so public and staff feel like two products).

## 7. Recommendation: Direction A
- It is the most **usable**: a time-ordered list is how people read class schedules, on handset and with a screen reader (principles 2 and 4), and the seat rings make availability the loudest data without hiding the number.
- It is **distinctive without photography**: speckled paper, throwing-ring drawing, ring wordmark and seat rings are specific to a pottery studio (swap test: replace the name with a yoga studio and the rings and vessel no longer fit).
- It **extends cleanly to the back office**: same palette and shapes, so Material 3 theming carries one brand across all 17 screens.
- Best contrast margins (13.6:1 body) and the least dependence on colour for meaning.
- A hybrid is possible at M2: B's drip-edge tile for the home intro only, or C's ring gauge as the seat motif; both are CSS-only and do not change the IA. Open question Q-UX-1 below.

## 8. Self-review (brand-review.md and design-review.md)
Method: I read my own HTML and CSS against each item; I could not run a browser or axe in this session (no shell tool), so items needing rendering are marked "to confirm on screenshots".
| # | Check | Result |
|---|---|---|
| 1 ★ Swap test | Pass for A (ring motif, vessel drawing, timetable numerals) and B (drip tiles); C passes through the ring gauge and ember palette but its overall dark-serif look is the closest to a generic "moody restaurant" and is the weakest on the swap test. |
| 2 ★ Generic-AI tells | Pass: no purple/indigo, no gradients as decoration (only functional conic gauge and a speckle texture), no glassmorphism, no emoji (glyphs used: bullet, circle, multiplication sign as text), no hero + 3 cards + CTA band, no stock images. Fonts are not Inter/Roboto/system stacks, and the screenshots now render in the real production typefaces (self-hosted OFL woff2). |
| 3 Traceability | Each direction cites principles above; tokens trace to the palette roles. |
| 4 ★ Functional core | Pass: price, seats, time, teacher, action visible per row without hover; booking rules in the class card before the button. |
| 5 ★ Price visible | Pass: "$45, paid at the studio" on every row and card (A), price in the tile footer (B, "paid at the studio" stated in the legend and class page), in the row meta (C). |
| 9 Type numbers | Body 16 px, leading 1.5, measure 66 ch; caps labels 0.05 to 0.1 em. Pass. |
| 10 ★ WCAG 2.2 AA | Contrast computed by hand (tokens.md, ⚠️ not tool-verified; run axe on the build). Focus ring 3 px offset 3 px (2.4.7, 2.4.11), targets ≥ 44 px (2.5.8), skip link, landmarks, `aria-current`, status never colour-only (chips carry text and a glyph), a closed cancel is replaced by the reason in text (customer) or disabled with a visible reason line (staff). Prefers-reduced-motion honoured in base.css. |
| 11 Motion | 120 to 400 ms ease-out; no scroll effects. |
| 12 ★ Interruptions | None: no popups, no newsletter, no chat. |
| 14 Copy | Real, in tone; no lorem. Sample data marked. One thing to check: the claim "we trim and fire them for you; collect about two weeks later" is invented sample detail that the studio owner must approve (C-05). |
| 16 States | Specified per screen in `pages/`. Prototyped: full, cancelled, too-late-to-cancel, waitlist position, error and locked fields (back office). Not prototyped (specified only): loading skeletons, empty and error states of the public pages. |
| Design-review (business) | Back office: one primary action per page (Create a class / Book for a customer / Save changes), consistent header, server-paginated table with right-aligned numbers, status chips with text, destructive actions name the object, card list on handset. |

**What I changed after the first pass:** (1) fixed the My-bookings sample so the "too late to cancel" example is consistent with the date shown (now Mon 11 Jan, 7:00 PM); (2) added visible text to every seat indicator (rings and gauge are decorative, `aria-hidden`); (3) gave the disabled cancel button an adjacent text reason rather than relying on the disabled state; (4) darkened the muted ink and accent after hand-calculating contrast.

**A2 fix round 1 (2026-12-21, from the design-critic):** real OFL fonts self-hosted in the prototype; price on Full rows; one "Booked" colour and no disabled-looking cancel on My bookings; "Menu" disclosure and account menu with Sign out in the public header; booking card follows the content on handset (reading order = visual order); "Sign in" button padding fixed in all three directions; back-office "Create a class" button text, roster cards on handset, after-start roster rules, no paging on the roster. Details: `.factory/reports/ux-designer-a2-fixes.md`.

**Known gaps:** the "Menu" open state and the loading/empty/error public states are specified in text, not drawn; the screenshots are re-rendered by the orchestrator after each fix round; the C-only hero trope shared with A (serif plus italic accent) is left as is and only matters if C or a hybrid is chosen.

## 9. Open UX questions (recommended defaults)
- **Q-UX-1** Which direction? Default: **A**. 
- **Q-UX-2** Studio name and address are placeholders ("Fig Street Pottery"). Default: keep as the fictional pilot identity.
- **Q-UX-3** Should the public site have a "Visit" page (hours, access, directions, C-07)? Default: yes, one static page not in 06-screens.md, added to the nav as a content page using the SCR-10 layout (flagged in navigation.md; needs spec-owner approval because it is not in the screen list). **Answered: yes (change proposal 2).**
- **Q-UX-4** Booking rules / FAQ page (C-08) likewise. Default: yes, same layout as SCR-10. **Answered: yes (change proposal 2).**
