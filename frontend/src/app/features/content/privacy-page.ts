import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { StudioStore } from '../../core/studio/studio-store';
import { EmailText } from '../../shared/ui/email-text/email-text';
import { telHref } from '../../shared/util/tel-href';
import { ContentPage, ContentSection } from './components/content-page';

/**
 * Privacy notice (US-07, AC-40.1, AC-40.2). It states only what the app does today, and says so where a stated period
 * is not yet applied automatically: change it with every change to what is collected, kept or sent.
 */
@Component({
  selector: 'app-privacy-page',
  imports: [EmailText, ContentPage, RouterLink],
  templateUrl: './privacy-page.html',
})
export class PrivacyPage {
  protected readonly studio = inject(StudioStore);
  protected readonly telHref = telHref;
  protected readonly summary = [
    'You can read the schedule without an account. You need an account to book.',
    'If you create an account, we keep your name, your email address, your phone number if you give it, and your bookings and waitlist places.',
    'We don’t sell or share information about you, and we don’t track you.',
    'The only cookies are the ones the site needs to work.',
  ];
  protected readonly sections: readonly ContentSection[] = [
    { id: 'who', title: 'Who we are and how to contact us' },
    { id: 'collect', title: 'What we collect, and why' },
    { id: 'retention', title: 'How long we keep it' },
    { id: 'receives', title: 'Who receives it' },
    { id: 'tracking', title: 'No selling, sharing or tracking' },
    { id: 'cookies', title: 'Cookies' },
    { id: 'rights', title: 'Your rights and how to use them' },
    { id: 'dnt', title: 'Do Not Track' },
    { id: 'changes', title: 'Changes to this notice' },
    { id: 'adults', title: 'Adults only' },
  ];
}
