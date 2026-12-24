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
  /** Back to the start of the page, for reading what an action has changed: focus leaves NVDA where it went. */
  fromTop: () => Promise<void>;
  /**
   * Reads on until `last` has been said, and returns all of it on one line: NVDA pauses where a line wraps on screen, so
   * a sentence can come in two phrases. Fails if `last` never is said.
   */
  readTo: (last: RegExp) => Promise<string>;
}

const SETTLE_MS = 3000;

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

/**
 * The tool enters a page with a click in its middle. On a form that is a field, where NVDA then stays and says "blank"
 * instead of reading: a cover takes the click. It comes first in the page: the tool's next key is Tab, which after a
 * cover at the end went on to the browser's own buttons and opened its tab search.
 */
async function enter(page: Page, reader: { navigateToWebContent: () => Promise<unknown> }): Promise<void> {
  await page.evaluate(() => {
    const cover = document.createElement('div');
    cover.id = 'screen-reader-cover';
    cover.setAttribute('aria-hidden', 'true');
    Object.assign(cover.style, { position: 'fixed', inset: '0', zIndex: '2147483647' });
    document.body.prepend(cover);
  });
  await reader.navigateToWebContent();
  await page.evaluate(() => document.getElementById('screen-reader-cover')?.remove());
}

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
        await enter(page, screenReader);
      },
      fromTop: () => enter(page, screenReader),
      heard: async (action) => {
        const { spokenPhrase } = await screenReader.capture(async () => {
          await action();
          await page.waitForTimeout(SETTLE_MS);
        });
        transcript.push(`[heard] ${spokenPhrase}`);
        return spokenPhrase;
      },
      readTo: async (last) => (await readUntil(screenReader, last, transcript)).replaceAll('\n', ' '),
    });
  },
});
