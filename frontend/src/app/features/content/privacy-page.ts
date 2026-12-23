import { Component, inject } from '@angular/core';
import { StudioStore } from '../../core/studio/studio-store';
import { telHref } from '../../shared/util/tel-href';
import { ContentPage, ContentSection } from './components/content-page';

/**
 * Privacy notice (US-07; the full text is US-40). It states only what the app does today: change it with every change
 * to what is collected, kept or sent.
 */
@Component({
  selector: 'app-privacy-page',
  imports: [ContentPage],
  templateUrl: './privacy-page.html',
})
export class PrivacyPage {
  protected readonly studio = inject(StudioStore);
  protected readonly telHref = telHref;
  protected readonly summary = [
    'You can read the schedule without an account. Customer accounts and online booking aren’t open yet.',
    'We don’t sell or share information about you, and we don’t track you.',
    'The only cookies are the ones the site needs to work.',
  ];
  protected readonly sections: readonly ContentSection[] = [
    { id: 'who', title: 'Who we are' },
    { id: 'collect', title: 'What we collect, and why' },
    { id: 'receives', title: 'Who receives it' },
    { id: 'tracking', title: 'No selling or tracking' },
    { id: 'cookies', title: 'Cookies' },
    { id: 'rights', title: 'Your rights' },
    { id: 'changes', title: 'Changes and age' },
  ];
}
