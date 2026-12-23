import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { StudioStore } from '../../core/studio/studio-store';
import { telHref } from '../../shared/util/tel-href';
import { ContentPage, ContentSection } from './components/content-page';

/** Visit and contact (C-07, OI-F2): the sample studio's facts, still waiting for the owner's approval. */
@Component({
  selector: 'app-visit-page',
  imports: [ContentPage, RouterLink],
  templateUrl: './visit-page.html',
})
export class VisitPage {
  protected readonly studio = inject(StudioStore);
  protected readonly telHref = telHref;
  protected readonly sections: readonly ContentSection[] = [
    { id: 'find', title: 'Where we are' },
    { id: 'access', title: 'Getting in' },
    { id: 'paying', title: 'When we’re open, and paying' },
  ];
}
