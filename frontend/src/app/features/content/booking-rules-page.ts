import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { StudioStore } from '../../core/studio/studio-store';
import { telHref } from '../../shared/util/tel-href';
import { ContentPage, ContentSection } from './components/content-page';

/** Booking rules (C-08, OI-F3). The same rules as the terms, in everyday words. */
@Component({
  selector: 'app-booking-rules-page',
  imports: [ContentPage, RouterLink],
  templateUrl: './booking-rules-page.html',
})
export class BookingRulesPage {
  protected readonly studio = inject(StudioStore);
  protected readonly telHref = telHref;
  protected readonly sections: readonly ContentSection[] = [
    { id: 'book', title: 'How to book' },
    { id: 'cancel', title: 'Cancelling in time' },
    { id: 'full', title: 'When a class is full' },
    { id: 'arrive', title: 'On the day' },
  ];
}
