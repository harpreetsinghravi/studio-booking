import { mkdir, writeFile } from 'node:fs/promises';
import { screenReaderTest } from '@guidepup/playwright';
import type { Page } from '@playwright/test';

import { readUntil, transcriptFile } from './transcript';

export { expect } from '@playwright/test';

interface Listening {
  /** Opens a page and puts the screen reader at its start. */
  open: (path: string, heading: string) => Promise<void>;
  /** Everything said while the action runs and just after it: focus moves, alerts, status messages. */
  heard: (action: () => Promise<unknown>) => Promise<string>;
  /** Reads on from the start of the page until `last` has been said, and returns all of it. Fails if it never is. */
  readTo: (last: RegExp) => Promise<string>;
}

const SETTLE_MS = 3000;

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

/** The transcript of each test is written to spoken/, also when it passes: an agent reads it (README). */
export const test = screenReaderTest.extend<{ transcript: string[]; listening: Listening }>({
  // All phrases of an announcement: with the default ("initial") `heard` got only the first one, "Sign in, button".
  screenReaderStartOptions: { capture: true },
  transcript: async ({}, use, info) => {
    const said: string[] = [];
    await use(said);
    await mkdir('spoken', { recursive: true });
    const file = transcriptFile(info.project.name, info.title, info.retry);
    await writeFile(file, `${info.title}\n\n${said.join('\n')}\n`);
  },
  listening: async ({ page, screenReader, transcript }, use) => {
    await use({
      open: async (path, name) => {
        await page.goto(path);
        await heading(page, name).waitFor();
        await screenReader.navigateToWebContent();
      },
      heard: async (action) => {
        const { spokenPhrase } = await screenReader.capture(async () => {
          await action();
          await page.waitForTimeout(SETTLE_MS);
        });
        transcript.push(`[heard] ${spokenPhrase}`);
        return spokenPhrase;
      },
      readTo: (last) => readUntil(screenReader, last, transcript),
    });
  },
});
