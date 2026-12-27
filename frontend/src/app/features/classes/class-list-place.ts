import { Service, inject } from '@angular/core';
import { AuthStore } from '../../core/auth/auth-store';

export interface ListParams {
  readonly period?: string;
  readonly page?: string;
  readonly teacher?: string;
}

/**
 * The tab and page of the class list that was open last, so that the form goes back there (E-02). The list records it
 * every time it shows, so opening the list from the navigation forgets an older page. Memory only, and only for the
 * person who was looking.
 */
@Service()
export class ClassListPlace {
  readonly #auth = inject(AuthStore);
  #last: { readonly ownerId: string; readonly params: ListParams } | null = null;

  remember(params: ListParams): void {
    this.#last = { ownerId: this.#auth.user()?.id ?? '', params };
  }

  params(): ListParams {
    return this.#last && this.#last.ownerId === (this.#auth.user()?.id ?? '') ? this.#last.params : {};
  }
}
