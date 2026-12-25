import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatStudioDay, formatTimeRange, keepTogether } from '../../shared/util/studio-date';
import type { OutcomeTone } from '../../shared/ui/outcome/outcome';
import { telHref } from '../../shared/util/tel-href';
import { looksBookable } from './cancel-message';
import { shortStudioDay } from './cancel-question';
import type { LeaveState } from './leave-waitlist-store';

/** The heading and look of each way leaving a waitlist can end (SCR-08, SCR-02). */
export function leaveHeading(state: LeaveState): { readonly heading: string; readonly tone: OutcomeTone } {
  switch (state.kind) {
    case 'left':
      return { heading: 'You left the waitlist', tone: 'ok' };
    case 'already':
      return { heading: 'Already off the waitlist', tone: 'info' };
    case 'promoted':
      return { heading: 'You have a seat', tone: 'warn' };
    case 'ended':
      return { heading: 'No longer on the waitlist', tone: 'warn' };
    case 'moved':
      return { heading: 'Your place has changed', tone: 'warn' };
    case 'changed':
      return { heading: 'This class has changed', tone: 'warn' };
    case 'gone':
      return { heading: 'Waitlist place not found', tone: 'warn' };
    case 'switched':
      return { heading: 'A different account is signed in', tone: 'warn' };
    case 'signed-out':
      return { heading: 'You’ve been signed out', tone: 'warn' };
    case 'failed':
      return state.problem === 'unknown' || state.problem === 'unread'
        ? { heading: 'We’re not sure yet', tone: 'warn' }
        : { heading: 'Still on the waitlist', tone: 'error' };
    default:
      return { heading: 'Still on the waitlist', tone: 'error' };
  }
}

/** What happened, in sentences. The host puts it under the heading of {@link leaveHeading}. */
@Component({
  selector: 'app-leave-message',
  imports: [RouterLink],
  template: `
    @let s = state();
    @switch (s.kind) {
      @case ('left') {
        <p>You left the waitlist for {{ s.entry.classInfo.title }}.</p>
        @if (s.checked) {
          <p>No answer came back at first, so we checked.</p>
        }
        @if (offerReturn() && ahead()) {
          <p>
            Changed your mind?
            <a [routerLink]="['/classes', s.entry.classInfo.id]">See {{ s.entry.classInfo.title }}</a> to join again, at
            the end of the list, while the waitlist is open.
          </p>
        }
      }
      @case ('already') {
        <p>You had already left the waitlist for {{ named() }}.</p>
      }
      @case ('promoted') {
        <p>A seat came free and you’re booked for {{ named() }}.</p>
        <p>If you don’t want it, cancel the booking.</p>
      }
      @case ('ended') {
        <p>Your place on the waitlist for {{ named() }} had already ended.</p>
      }
      @case ('moved') {
        @if (s.entry.position) {
          <p>You’re now number {{ s.entry.position }} on the waitlist for {{ named() }}.</p>
        }
        <p>Nothing was changed. If you still want to leave, press the leave button again.</p>
      }
      @case ('changed') {
        <p>It’s now {{ s.entry.classInfo.title }}, {{ now() }}. You’re still on the waitlist.</p>
        <p>If you still want to leave, press the leave button again.</p>
      }
      @case ('gone') {
        <p>We can’t find your place on the waitlist for {{ named() }} any more.</p>
      }
      @case ('failed') {
        @switch (s.problem) {
          @case ('failed') {
            <p>Something went wrong, so you’re still on the waitlist for {{ named() }}.</p>
            <p>
              @if (phone(); as number) {
                Try again, or call <a class="nowrap" [href]="telHref(number)">{{ number }}</a>.
              } @else {
                Try again, or call the studio.
              }
            </p>
          }
          @case ('busy') {
            <p>The booking system is busy, so you’re still on the waitlist for {{ named() }}.</p>
            <p>Try again in a moment.</p>
          }
          @case ('unknown') {
            <p>{{ s.noAnswer ? 'We lost the connection.' : 'Something went wrong.' }}</p>
            <p>You still show as on the waitlist for {{ named() }}.</p>
            <p>Try again: we’ll check first.</p>
          }
          @default {
            <p>We couldn’t confirm whether you left the waitlist for {{ named() }}.</p>
            <p>Try again: we’ll check first.</p>
            @if (phone(); as number) {
              <p>
                Or call <a class="nowrap" [href]="telHref(number)">{{ number }}</a>.
              </p>
            }
          }
        }
      }
      @case ('switched') {
        <p>You’re now signed in as {{ name() }}.</p>
        @if (s.unsure) {
          <p>We couldn’t confirm whether the other account left the waitlist.</p>
        }
      }
      @case ('signed-out') {
        <p>We couldn’t confirm whether you left the waitlist.</p>
        <p>Sign in and open My bookings to check.</p>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    p {
      margin: 0;
      overflow-wrap: anywhere;
    }
    a {
      color: var(--c-ink);
    }
  `,
})
export class LeaveMessage {
  readonly state = input.required<LeaveState>();
  /** The studio's phone. */
  readonly phone = input<string | undefined>();
  /** Who is signed in now. */
  readonly name = input<string>('');
  /** A link back to the class, where the page isn't the class's own. */
  readonly offerReturn = input(false);
  protected readonly telHref = telHref;
  protected readonly ahead = computed(() => looksBookable(this.state().entry.classInfo));

  /** "Pinch pots on Sat 16 Jan" */
  protected readonly named = computed(() => {
    const { title, startAt } = this.state().entry.classInfo;
    return `${title} on ${keepTogether(shortStudioDay(startAt))}`;
  });
  protected readonly now = computed(() => {
    const { startAt, endAt } = this.state().entry.classInfo;
    return keepTogether(`${formatStudioDay(startAt)}, ${formatTimeRange(startAt, endAt)}`);
  });
}
