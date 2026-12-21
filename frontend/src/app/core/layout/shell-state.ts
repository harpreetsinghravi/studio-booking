import { Service, signal } from '@angular/core';

/** What a routed page may ask of the public shell around it. */
@Service()
export class ShellState {
  readonly #plainHeader = signal(false);

  /** Staff set-password links get a header with the studio name only (SCR-07). */
  readonly plainHeader = this.#plainHeader.asReadonly();

  setPlainHeader(plain: boolean): void {
    this.#plainHeader.set(plain);
  }
}
