import { Component, inject } from '@angular/core';
import { StudioStore } from '../../core/studio/studio-store';
import { EmailText } from '../../shared/ui/email-text/email-text';
import { telHref } from '../../shared/util/tel-href';
import { ContentPage, ContentSection } from './components/content-page';

/**
 * Accessibility statement (US-07; AC-40.4). Claims only checks that were really made: change the date and the list
 * with each new round of checks.
 */
@Component({
  selector: 'app-accessibility-page',
  imports: [EmailText, ContentPage],
  templateUrl: './accessibility-page.html',
})
export class AccessibilityPage {
  protected readonly studio = inject(StudioStore);
  protected readonly telHref = telHref;
  protected readonly sections: readonly ContentSection[] = [
    { id: 'aim', title: 'What we aim for' },
    { id: 'checked', title: 'How it was checked' },
    { id: 'limits', title: 'Known limitations' },
    { id: 'report', title: 'Report a barrier' },
  ];
}
