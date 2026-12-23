import { Component, inject } from '@angular/core';
import { StudioStore } from '../../core/studio/studio-store';
import { telHref } from '../../shared/util/tel-href';
import { ContentPage, ContentSection } from './components/content-page';

/** Terms of booking (US-07; AC-40.3 with booking). "Online booking isn't open yet" goes when it opens (2b). */
@Component({
  selector: 'app-terms-page',
  imports: [ContentPage],
  templateUrl: './terms-page.html',
})
export class TermsPage {
  protected readonly studio = inject(StudioStore);
  protected readonly telHref = telHref;
  protected readonly summary = [
    'Booking online will be free. You pay the class price at the studio.',
    'You can cancel online until 24 hours before the class starts. After that, call the studio.',
    'No fee for a late cancellation or for missing a class.',
  ];
  protected readonly sections: readonly ContentSection[] = [
    { id: 'studio', title: 'Who we are' },
    { id: 'account', title: 'Your account' },
    { id: 'booking', title: 'Booking and paying' },
    { id: 'cancelling', title: 'Cancelling' },
    { id: 'waitlist', title: 'The waitlist' },
    { id: 'studio-cancels', title: 'If the studio cancels' },
    { id: 'cooling-off', title: 'No cooling-off period' },
  ];
}
