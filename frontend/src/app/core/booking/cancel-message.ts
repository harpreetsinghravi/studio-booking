import { Component, computed, input } from '@angular/core';
import { formatStudioDay, formatTimeRange, keepTogether } from '../../shared/util/studio-date';
import { telHref } from '../../shared/util/tel-href';
import type { OutcomeTone } from '../../shared/ui/outcome/outcome';
import type { CancelState } from './cancel-booking-store';
import { shortStudioDay } from './cancel-question';

/** The heading and look of each way a customer's cancellation can end (SCR-08, SCR-02). */
export function cancelHeading(state: CancelState): { readonly heading: string; readonly tone: OutcomeTone } {
  switch (state.kind) {
    case 'cancelled':
      return { heading: 'Booking cancelled', tone: 'ok' };
    case 'already':
    case 'by-studio':
    case 'not-confirmed':
      return { heading: 'Already cancelled', tone: 'info' };
    case 'class-cancelled':
      return { heading: 'Class cancelled', tone: 'warn' };
    case 'gone':
      return { heading: 'Booking not found', tone: 'warn' };
    case 'changed':
      return { heading: 'This class has changed', tone: 'warn' };
    case 'switched':
      return { heading: 'A different account is signed in', tone: 'warn' };
    case 'signed-out':
      return { heading: 'You’ve been signed out', tone: 'warn' };
    case 'failed':
      return state.problem === 'unknown' || state.problem === 'unread'
        ? { heading: 'We’re not sure yet', tone: 'warn' }
        : { heading: 'Not cancelled', tone: 'error' };
    default:
      return { heading: 'Not cancelled', tone: 'error' };
  }
}

/** What happened, in sentences. The host puts it under the heading of {@link cancelHeading}. */
@Component({
  selector: 'app-cancel-message',
  template: `
    @let s = state();
    @switch (s.kind) {
      @case ('cancelled') {
        <p>Your booking for {{ named() }} is cancelled.</p>
        <p>1 seat is free again.</p>
        @if (s.checked) {
          <p>No answer came back at first, so we checked.</p>
        }
      }
      @case ('already') {
        <p>You had already cancelled your booking for {{ named() }}.</p>
      }
      @case ('by-studio') {
        <p>The studio had already cancelled your booking for {{ named() }}.</p>
      }
      @case ('not-confirmed') {
        <p>Your booking for {{ named() }} has already been cancelled.</p>
      }
      @case ('class-cancelled') {
        <p>{{ named() }} has been cancelled, so there is nothing for you to cancel.</p>
      }
      @case ('gone') {
        <p>We can’t find your booking for {{ named() }} any more.</p>
      }
      @case ('started') {
        <p>{{ named() }} has already started. Your booking was not cancelled.</p>
      }
      @case ('too-late') {
        <p>Too late to cancel online. Please contact the studio.</p>
        <p>Your booking for {{ named() }} has not been cancelled.</p>
        @if (s.studioPhone ?? phone(); as number) {
          <p>
            Studio phone: <a class="nowrap" [href]="telHref(number)">{{ number }}</a>
          </p>
        }
      }
      @case ('changed') {
        <p>It’s now {{ s.booking.classInfo.title }}, {{ now() }}. Nothing was cancelled.</p>
        <p>If you still want to cancel, press Cancel booking.</p>
      }
      @case ('failed') {
        @switch (s.problem) {
          @case ('failed') {
            <p>Something went wrong, so your booking for {{ named() }} was not cancelled.</p>
            <p>
              @if (phone(); as number) {
                Try again, or call <a class="nowrap" [href]="telHref(number)">{{ number }}</a>.
              } @else {
                Try again, or call the studio.
              }
            </p>
          }
          @case ('busy') {
            <p>The booking system is busy, so your booking for {{ named() }} was not cancelled.</p>
            <p>Try again in a moment.</p>
          }
          @default {
            <p>
              {{ s.noAnswer ? 'We lost the connection while cancelling.' : 'Something went wrong while cancelling.' }}
            </p>
            @if (s.problem === 'unknown') {
              <p>Your booking for {{ named() }} still shows as booked.</p>
              <p>Try again: we’ll check first, so nothing is done twice.</p>
            } @else {
              <p>We can’t check your booking for {{ named() }} right now.</p>
              <p>Check your email before you rely on it, or try again: we’ll check first.</p>
              @if (phone(); as number) {
                <p>
                  You can also call <a class="nowrap" [href]="telHref(number)">{{ number }}</a>.
                </p>
              }
            }
          }
        }
      }
      @case ('switched') {
        <p>You’re now signed in as {{ name() }}.</p>
        @if (s.unsure) {
          <p>We couldn’t confirm whether the other account’s booking was cancelled. Check that account’s email.</p>
          @if (phone(); as number) {
            <p>
              Or call <a class="nowrap" [href]="telHref(number)">{{ number }}</a>.
            </p>
          }
        }
      }
      @case ('signed-out') {
        <p>We couldn’t confirm whether your booking was cancelled.</p>
        <p>Check your email, or sign in and open My bookings.</p>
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
export class CancelMessage {
  readonly state = input.required<CancelState>();
  /** The studio's phone. */
  readonly phone = input<string | undefined>();
  /** Who is signed in now. */
  readonly name = input<string>('');
  protected readonly telHref = telHref;

  /** "Pinch pots on Sat 16 Jan" */
  protected readonly named = computed(() => {
    const { title, startAt } = this.state().booking.classInfo;
    return `${title} on ${keepTogether(shortStudioDay(startAt))}`;
  });
  protected readonly now = computed(() => {
    const { startAt, endAt } = this.state().booking.classInfo;
    return keepTogether(`${formatStudioDay(startAt)}, ${formatTimeRange(startAt, endAt)}`);
  });
}
