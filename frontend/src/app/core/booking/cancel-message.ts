import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { MyBooking } from '../../api/types.gen';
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
    case 'too-late':
    case 'started':
      return state.unsure
        ? { heading: 'We’re not sure yet', tone: 'warn' }
        : { heading: 'Not cancelled', tone: 'error' };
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

/** Whether the class can still be invited back to: not cancelled, not started. Seats are for its page to say. */
export function looksBookable(classInfo: MyBooking['classInfo']): boolean {
  return classInfo.status !== 'CANCELLED' && Date.parse(classInfo.startAt) > Date.now();
}

/** What happened, in sentences. The host puts it under the heading of {@link cancelHeading}. */
@Component({
  selector: 'app-cancel-message',
  imports: [NgTemplateOutlet, RouterLink],
  template: `
    @let s = state();
    @switch (s.kind) {
      @case ('cancelled') {
        <p>Your booking for {{ named() }} is cancelled.</p>
        @if (s.checked) {
          <p>No answer came back at first, so we checked.</p>
        }
        <ng-container *ngTemplateOutlet="rebook" />
      }
      @case ('already') {
        <p>You had already cancelled your booking for {{ named() }}.</p>
        <ng-container *ngTemplateOutlet="rebook" />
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
        <p>
          {{ named() }} has already started.
          {{ s.unsure ? 'We’re not sure whether your booking was cancelled.' : 'Your booking was not cancelled.' }}
        </p>
      }
      @case ('too-late') {
        <p>Too late to cancel online. Please contact the studio.</p>
        @if (s.unsure) {
          <p>We’re still not sure whether your booking for {{ named() }} was cancelled.</p>
        } @else {
          <p>Your booking for {{ named() }} has not been cancelled.</p>
        }
        @if (s.studioPhone ?? phone(); as number) {
          <p>
            Studio phone: <a class="nowrap" [href]="telHref(number)">{{ number }}</a>
          </p>
        }
      }
      @case ('changed') {
        <p>
          It’s now {{ s.booking.classInfo.title }}, {{ now() }}.
          {{ s.unsure ? 'We’re still not sure whether your booking was cancelled.' : 'Nothing was cancelled.' }}
        </p>
        @if (s.booking.cancellableOnline) {
          <p>If you still want to cancel, press Cancel booking.</p>
        }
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
          @case ('unknown') {
            <p>
              {{ s.noAnswer ? 'We lost the connection while cancelling.' : 'Something went wrong while cancelling.' }}
            </p>
            <p>Your booking for {{ named() }} still shows as booked.</p>
            <p>Try again: we’ll check first, so nothing is done twice.</p>
          }
          @default {
            <p>We couldn’t confirm whether your booking for {{ named() }} was cancelled.</p>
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
          <p>We couldn’t confirm whether the other account’s booking was cancelled. Check that account’s email.</p>
          @if (phone(); as number) {
            <p>
              Or call <a class="nowrap" [href]="telHref(number)">{{ number }}</a>.
            </p>
          }
        } @else if (s.refused) {
          <p>Nothing was cancelled.</p>
        }
        @if (next()) {
          <p>{{ next() }}</p>
        }
      }
      @case ('signed-out') {
        <p>We couldn’t confirm whether your booking was cancelled.</p>
        <p>Check your email, or sign in and open My bookings.</p>
      }
    }
    <ng-template #rebook>
      @if (offerRebooking() && bookable()) {
        <p>
          Changed your mind?
          <a [routerLink]="['/classes', state().booking.classInfo.id]">See {{ state().booking.classInfo.title }}</a>
          to book again while seats are left.
        </p>
      }
    </ng-template>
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
  /** With another account signed in: whom the next press on this page is for. */
  readonly next = input('');
  /** A link back to the class, where the page isn't the class's own. */
  readonly offerRebooking = input(false);
  protected readonly telHref = telHref;
  protected readonly bookable = computed(() => looksBookable(this.state().booking.classInfo));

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
