import { Component, inject } from '@angular/core';
import { StudioStore } from '../../core/studio/studio-store';
import { EmailText } from '../../shared/ui/email-text/email-text';
import { telHref } from '../../shared/util/tel-href';
import { ContentPage, ContentSection } from './components/content-page';

/** Terms of booking (US-07; AC-40.3 with booking). */
@Component({
  selector: 'app-terms-page',
  imports: [EmailText, ContentPage],
  templateUrl: './terms-page.html',
})
export class TermsPage {
  protected readonly studio = inject(StudioStore);
  protected readonly telHref = telHref;
  protected readonly summary = [
    'Booking online is free. You pay the class price at the studio.',
    'You can cancel online until 24 hours before a class. After that, call the studio.',
    'If you’re on a waitlist and a seat comes free, it’s booked for you.',
    'No fee for a late cancellation or for missing a class.',
  ];
  protected readonly sections: readonly ContentSection[] = [
    { id: 'studio', title: 'Who we are' },
    { id: 'account', title: 'Your account' },
    { id: 'booking', title: 'Booking and paying' },
    { id: 'cancelling', title: 'Cancelling' },
    { id: 'waitlist', title: 'The waitlist' },
    { id: 'studio-cancels', title: 'If the studio cancels' },
    { id: 'closing', title: 'Closing your account' },
    { id: 'cooling-off', title: 'No cooling-off period' },
  ];
}
