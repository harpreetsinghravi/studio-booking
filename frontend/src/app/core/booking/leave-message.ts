import { NgTemplateOutlet } from '@angular/common';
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
      // Places are given in the order of joining, so a number only ever gets smaller.
      return { heading: state.unsure ? 'We’re not sure yet' : 'You’ve moved up', tone: 'warn' };
    case 'changed':
      return { heading: 'This class has changed', tone: 'warn' };
    case 'gone':
      return { heading: 'Waitlist place not found', tone: 'warn' };
    case 'switched':
      return { heading: 'A different account is signed in', tone: 'warn' };
    case 'signed-out':
      return { heading: 'You’ve been signed out', tone: 'warn' };
    case 'failed':
      // `unknown`: read back and still waiting, but the request may yet take effect (R11).
      if (state.problem === 'unread' || state.problem === 'unknown') {
        return { heading: 'We’re not sure yet', tone: 'warn' };
      }
      return { heading: 'Still on the waitlist', tone: 'error' };
    default:
      return { heading: 'Still on the waitlist', tone: 'error' };
  }
}

/** What happened, in sentences. The host puts it under the heading of {@link leaveHeading}. */
@Component({
  selector: 'app-leave-message',
  imports: [NgTemplateOutlet, RouterLink],
  template: `
    @let s = state();
    @switch (s.kind) {
      @case ('left') {
        <p>You left the waitlist for {{ s.entry.classInfo.title }}.</p>
        @if (s.checked) {
          <p>That took longer than usual, but you’re off the list.</p>
        }
        @if (!offerReturn()) {
          <p>If you join again, you go to the end of the list.</p>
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
        <p>A seat came free before you left the waitlist, so you’re booked for {{ named() }}.</p>
        <p>If you don’t want it, cancel the booking.</p>
      }
      @case ('ended') {
        <p>Your place on the waitlist for {{ named() }} had already ended.</p>
      }
      @case ('moved') {
        @if (s.unsure) {
          <p>We’re still not sure whether you left. You show as waiting for {{ named() }}.</p>
        } @else if (s.entry.position) {
          <p>You’re now number {{ s.entry.position }} for {{ named() }}, and still on the waitlist.</p>
        } @else {
          <p>You’re still on the waitlist for {{ named() }}.</p>
        }
        <ng-container *ngTemplateOutlet="again" />
      }
      @case ('changed') {
        <p>
          It’s now {{ s.entry.classInfo.title }}, {{ now() }}.
          {{ s.unsure ? 'We’re still not sure whether you left the waitlist.' : 'You’re still on the waitlist.' }}
        </p>
        <ng-container *ngTemplateOutlet="again" />
      }
      @case ('gone') {
        <p>We can’t find your place on the waitlist for {{ named() }} any more.</p>
      }
      @case ('failed') {
        @if (s.problem === 'unread') {
          <p>We couldn’t confirm whether you left the waitlist for {{ named() }}.</p>
          @if (canLeave()) {
            <p>Try again: we’ll check first.</p>
          }
          <ng-container *ngTemplateOutlet="elsewhere" />
          @if (phone(); as number) {
            <p>
              {{ canLeave() || myBookings() ? 'Or call' : 'Call' }}
              <a class="nowrap" [href]="telHref(number)">{{ number }}</a>.
            </p>
          }
        } @else if (s.problem === 'unknown') {
          @if (s.entry.position) {
            <p>You still show as number {{ s.entry.position }} on the waitlist for {{ named() }}.</p>
          } @else {
            <p>You still show as waiting for {{ named() }}.</p>
          }
          @if (canLeave()) {
            <p>Try again: we’ll check first.</p>
          }
          <ng-container *ngTemplateOutlet="elsewhere" />
        } @else {
          <p>We couldn’t take you off the waitlist just now.</p>
          @if (s.entry.position) {
            <p>You’re still number {{ s.entry.position }}.</p>
          } @else {
            <p>You’re still on the waitlist.</p>
          }
          <ng-container *ngTemplateOutlet="elsewhere" />
          <p>
            {{ canLeave() ? 'Try again in a moment, or call' : 'You can also call' }}
            @if (phone(); as number) {
              <a class="nowrap" [href]="telHref(number)">{{ number }}</a>.
            } @else {
              the studio.
            }
          </p>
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
    <ng-template #again>
      @if (canLeave()) {
        <p>If you still want to leave, press {{ button() }} again.</p>
      }
      <ng-container *ngTemplateOutlet="elsewhere" />
    </ng-template>
    <!-- The class page has no button any more, and My bookings still does (OI-L8). -->
    <ng-template #elsewhere>
      @if (!canLeave() && myBookings()) {
        <p>You can still leave it from <a routerLink="/my/bookings">My bookings</a>.</p>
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
export class LeaveMessage {
  readonly state = input.required<LeaveState>();
  /** The studio's phone. */
  readonly phone = input<string | undefined>();
  /** Who is signed in now. */
  readonly name = input<string>('');
  /** A link back to the class, where the page isn't the class's own. */
  readonly offerReturn = input(false);
  /** Whether this page shows the button for leaving this place. A message never names one that isn't there. */
  readonly canLeave = input(true);
  /** Whether My bookings offers leaving where this page doesn't. */
  readonly myBookings = input(false);
  protected readonly telHref = telHref;
  /** The name of the button on this page. */
  protected readonly button = computed(() => (this.offerReturn() ? 'Leave waitlist' : 'Leave the waitlist'));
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
