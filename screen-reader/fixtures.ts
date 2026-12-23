import { mkdir, writeFile } from 'node:fs/promises';
import { screenReaderTest } from '@guidepup/playwright';
import type { Page } from '@playwright/test';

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
const MAX_STEPS = 200;

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

/** The transcript of each test is written to spoken/, also when it passes: an agent reads it (README). */
export const test = screenReaderTest.extend<{ transcript: string[]; listening: Listening }>({
  transcript: async ({}, use, info) => {
    const said: string[] = [];
    await use(said);
    await mkdir('spoken', { recursive: true });
    const name = info.title.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 80);
    await writeFile(`spoken/${info.project.name}-${name}.txt`, `${info.title}\n\n${said.join('\n')}\n`);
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
      readTo: async (last) => {
        const said = [await screenReader.lastSpokenPhrase()];
        while (!last.test(said[said.length - 1])) {
          if (said.length > MAX_STEPS) throw new Error(`"${last}" was never said:\n${said.join('\n')}`);
          await screenReader.next();
          said.push(await screenReader.lastSpokenPhrase());
        }
        transcript.push(...said);
        return said.join('\n');
      },
    });
  },
});
