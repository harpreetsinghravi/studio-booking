import { Component, ElementRef, computed, input, output, viewChild } from '@angular/core';
import type { RosterWaitlistEntry } from '../../../api/types.gen';
import { EmailText } from '../../../shared/ui/email-text/email-text';
import { ErrorState } from '../../../shared/ui/error-state/error-state';
import { keepRowFocus } from '../../../shared/util/keep-row-focus';
import { keepTogether, studioParts } from '../../../shared/util/studio-date';
import { telHref } from '../../../shared/util/tel-href';

interface Row {
  readonly id: string;
  readonly position: number;
  /** "Former customer" once the record is anonymised (AC-37.2). */
  readonly name: string;
  readonly email: string | null;
  readonly phone: string | null;
  readonly joined: string;
}

/**
 * SCR-13, the waitlist section (US-32): who waits, in order, with how to reach them. On a cancelled class, who was
 * waiting when it was cancelled (AC-32.4). No action per row (OI-9).
 */
@Component({
  selector: 'app-roster-waitlist',
  imports: [EmailText, ErrorState],
  templateUrl: './roster-waitlist.html',
  styleUrls: ['../roster-lists.scss'],
})
export class RosterWaitlist {
  /** `undefined` until the list has been read. */
  readonly entries = input.required<readonly RosterWaitlistEntry[] | undefined>();
  readonly failed = input(false);
  readonly cancelled = input(false);
  readonly compact = input(false);
  readonly retry = output<void>();

  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');
  protected readonly telHref = telHref;
  protected readonly rows = computed<readonly Row[]>(() => (this.entries() ?? []).map(toRow));
  protected readonly heading = computed(() => {
    const title = this.cancelled() ? 'Waiting when the class was cancelled' : 'Waitlist';
    return this.entries() ? `${title} (${this.rows().length})` : title;
  });

  constructor() {
    keepRowFocus(this.rows);
  }

  /** The button goes while the list is read: the section's heading has the focus, not the top of the page. */
  protected loadAgain(): void {
    this.title().nativeElement.focus();
    this.retry.emit();
  }
}

function toRow(entry: RosterWaitlistEntry): Row {
  const at = studioParts(entry.joinedAt);
  return {
    id: entry.entryId,
    position: entry.position,
    name: entry.customer?.name ?? 'Former customer',
    email: entry.customer?.email ?? null,
    phone: entry.customer?.phone ?? null,
    joined: keepTogether(`${at.weekday} ${at.day} ${at.month}, ${at.clock}`),
  };
}
