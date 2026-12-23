import { expect, test } from '@playwright/test';

/** Mailpit (the dev/gate mail catcher). The gate publishes its own port; see E2E_MAILPIT_URL. */
const MAILPIT = (process.env['E2E_MAILPIT_URL'] ?? 'http://localhost:8025').replace(/\/$/, '');

interface MailpitSearch {
  messages?: { ID: string }[];
}
interface MailpitMessage {
  Subject?: string;
  Text?: string;
  HTML?: string;
}

export interface Mail {
  subject: string;
  text: string;
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${MAILPIT}${path}`);
  if (!response.ok) throw new Error(`Mailpit ${path} answered ${response.status}`);
  return (await response.json()) as T;
}

/**
 * The newest mail to `address`. The outbox sender runs every 15 s (NFR-08), so this polls (no sleeps) for up to
 * 45 s. Search is by the full address; the result is checked client-side in case a Mailpit version ignores `to:`.
 */
export async function newestMailTo(address: string, accept: (mail: Mail) => boolean = () => true): Promise<Mail> {
  // A mail can take a full sender cycle to arrive, which says nothing about the test: give that time back, so a test
  // that waits for several mails doesn't run out of its own.
  const info = test.info();
  if (info.timeout > 0) info.setTimeout(info.timeout + 20_000);
  let found: Mail | undefined;
  await expect
    .poll(
      async () => {
        const search = await getJson<MailpitSearch>(`/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`);
        for (const { ID } of search.messages ?? []) {
          const message = await getJson<MailpitMessage & { To?: { Address: string }[] }>(`/api/v1/message/${ID}`);
          if (message.To && !message.To.some((to) => to.Address.toLowerCase() === address.toLowerCase())) continue;
          const mail = { subject: message.Subject ?? '', text: message.Text ?? '' };
          if (!accept(mail)) continue;
          found = mail;
          return true;
        }
        return false;
      },
      { message: `a mail to ${address} in Mailpit`, timeout: 45_000, intervals: [500, 1000, 2000] },
    )
    .toBe(true);
  return found as Mail;
}

/** How many mails `address` has received. Only meaningful once a later mail has arrived (the outbox is a queue). */
export async function mailCountTo(address: string): Promise<number> {
  const search = await getJson<MailpitSearch>(`/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`);
  return search.messages?.length ?? 0;
}

export interface EmailedLink {
  /** Path and fragment to open on the app under test, whatever host the email was built with. */
  path: string;
  /** The token from the URL fragment (`#token=…`, C-1). */
  token: string;
}

/** Extracts the first `…#token=…` link from a mail body. A token in a query string is deliberately not matched. */
export function linkIn(mail: Mail): EmailedLink {
  const match = mail.text.match(/https?:\/\/[^\s<>"]+#token=([A-Za-z0-9._~-]+)/);
  expect(match, `a #token link in the email:\n${mail.text}`).not.toBeNull();
  const url = new URL(match![0]);
  return { path: `${url.pathname}${url.hash}`, token: match![1] };
}
