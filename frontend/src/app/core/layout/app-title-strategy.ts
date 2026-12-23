import { Service, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { StudioStore } from '../studio/studio-store';

/**
 * Document titles: "<Page> | <Studio>" for the public site and "<Page> | <Studio> back office" for /office
 * (navigation.md §4; WCAG 2.4.2: unique, descriptive titles).
 */
@Service()
export class AppTitleStrategy extends TitleStrategy {
  readonly #title = inject(Title);
  readonly #studio = inject(StudioStore);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.#set(this.buildTitle(snapshot), snapshot.url.split(/[?#]/)[0].startsWith('/office'));
  }

  /** For a back-office page that turns out to be something else than its route says. */
  setOfficeTitle(page: string): void {
    this.#set(page, true);
  }

  #set(page: string | undefined, office: boolean): void {
    const studio = this.#studio.name();
    const site = office ? `${studio} back office` : studio;
    this.#title.setTitle(page ? `${page} | ${site}` : site);
  }
}
