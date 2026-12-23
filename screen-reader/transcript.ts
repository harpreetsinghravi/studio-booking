// What of the check needs no screen reader (tested by the factory: core/scripts/test/screen-reader.test.mjs).

/** The two commands of a screen reader that reading on needs. */
interface Reader {
  next: () => Promise<unknown>;
  lastSpokenPhrase: () => Promise<string>;
}

const MAX_STEPS = 200;

/** Each attempt has its own file: a passing retry must not erase what the failed one heard. */
export function transcriptFile(project: string, title: string, retry: number): string {
  const name = title.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 80);
  return `spoken/${project}-${name}${retry ? `-retry${retry}` : ''}.txt`;
}

/**
 * Reads on until `last` has been said and returns all of it. Every phrase goes into the transcript as it is heard, so a
 * failure leaves it there too. At the end of a page a screen reader repeats the last item instead of moving.
 */
export async function readUntil(reader: Reader, last: RegExp, transcript: string[], maxSteps = MAX_STEPS) {
  const said: string[] = [];
  for (;;) {
    const phrase = await reader.lastSpokenPhrase();
    said.push(phrase);
    transcript.push(phrase);
    if (last.test(phrase)) return said.join('\n');
    if (said.length >= 3 && said.slice(-3).every((each) => each === phrase))
      throw new Error(`"${last}" was never said: the end of the page was reached:\n${said.join('\n')}`);
    if (said.length > maxSteps) throw new Error(`"${last}" was never said:\n${said.join('\n')}`);
    await reader.next();
  }
}
