import { expect, type Locator, type Page } from '@playwright/test';

/** A class's row or card in the back-office list, on whichever page it is (other tests add classes all the time). */
export async function listedClass(page: Page, title: string): Promise<Locator> {
  const found = page.locator('tr[mat-row], li.card').filter({ hasText: title });
  const next = page.getByRole('button', { name: 'Next page' });
  await expect(page.locator('tr[mat-row], li.card').first()).toBeVisible();
  while ((await found.count()) === 0) {
    await expect(next, `a further page of the class list to search for "${title}"`).toBeEnabled();
    const first = page.locator('tr[mat-row], li.card').first();
    const before = await first.innerText();
    await next.click();
    await expect(first).not.toHaveText(before, { useInnerText: true });
  }
  return found;
}

export const listItem = (over: Record<string, unknown> = {}) => ({
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Wheel throwing basics',
  startAt: '2027-01-12T23:30:00Z',
  startLocal: '2027-01-12T18:30',
  durationMinutes: 120,
  teacherName: 'Mira Chen',
  promotionCutoff: '2027-01-12T21:30:00Z',
  capacity: 8,
  confirmedCount: 8,
  waitingCount: 2,
  status: 'SCHEDULED',
  started: false,
  ...over,
});

export const listPage = (content: unknown[]) => ({
  content,
  page: { number: 0, size: 10, totalElements: content.length, totalPages: content.length > 0 ? 1 : 0 },
});
