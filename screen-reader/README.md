# Screen reader check

A real screen reader (NVDA with Chromium, on a GitHub-hosted Windows machine) reads the production build. The API answers are fixed (`stubs.mjs`): the check is about what is said, not about the server. No person listens (factory ADR-014): the qa-engineer agent reads `spoken/*.txt` from the run's artifact against the purpose of each page.

- **When:** pull requests that touch `frontend/` or this folder, and by hand from the Actions tab. Free for public repositories. In a private one Windows minutes count against the plan, so it runs only when the repository variable `SCREEN_READER_ENABLED` is `true` (owner's decision: it can cost money).
- **Per slice:** one test for each new page (read it through) and each new way an action can end (saved, refused, invalid form). Speech that the page causes by itself is only heard inside `heard(...)`; the log of the screen reader holds answers to commands only.
- **Patterns:** NVDA speaks addresses its own way ("hello at example dot com"), so assert on words, and look at the transcript before writing the pattern.
- **Not locally:** the tool takes over the machine. VoiceOver is supported too (`macos-*` runners, WebKit), but a hosted Mac was not free three times out of three when this was written (2026-12-23).
- **A run that never got a machine is "not run", never a pass.** This is not the opinion of a screen reader user: say so in the accessibility statement.
