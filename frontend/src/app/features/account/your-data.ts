import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
  Component,
  DestroyRef,
  DOCUMENT,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { StudioStore } from '../../core/studio/studio-store';
import { ErrorSummary } from '../../shared/ui/error-summary/error-summary';
import { AppIcon } from '../../shared/ui/icon/app-icon';
import { clearIfStillSaid } from '../../shared/util/clear-if-still-said';
import type { DownloadResult, MyAccount } from './my-account-store';

const BUSY = 'Preparing your file…';

/** "Your data": a copy of what is kept about the person, as a file (US-36, AC-36.1, AC-36.2). */
@Component({
  selector: 'app-your-data',
  imports: [MatButtonModule, MatIconModule, MatProgressBarModule, AppIcon, ErrorSummary],
  templateUrl: './your-data.html',
  styleUrl: './account-section.scss',
})
export class YourData {
  readonly account = input.required<MyAccount>();

  readonly #studio = inject(StudioStore);
  readonly #announcer = inject(LiveAnnouncer);
  readonly #document = inject(DOCUMENT);
  readonly #injector = inject(Injector);
  #left = false;

  protected readonly busy = signal(false);
  protected readonly result = signal<DownloadResult | null>(null);
  protected readonly done = computed(() => {
    const result = this.result();
    if (result?.kind !== 'done') return '';
    const size = Math.max(1, Math.round(result.bytes / 1024));
    return `Your file was handed to your browser: ${result.name} (JSON, about ${size} KB). Look in your downloads.`;
  });
  protected readonly problems = computed(() => {
    const result = this.result();
    if (result?.kind !== 'failed') return [];
    const phone = this.#studio.details()?.phone;
    const message = result.offline
      ? 'We couldn’t reach the server, so nothing was downloaded. Check your connection and try again.'
      : `We couldn’t prepare your file, so nothing was downloaded. Try again${phone ? `, or call ${phone}` : ''}.${
          result.reference ? ` Reference: ${result.reference}` : ''
        }`;
    return [{ message }];
  });
  private readonly summary = viewChild(ErrorSummary);

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.#left = true));
  }

  protected async download(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.result.set(null);
    this.account().settle();
    const announced = this.#announcer.announce(BUSY, 'polite');
    let result: DownloadResult;
    try {
      result = await this.account().download();
    } finally {
      clearIfStillSaid(this.#announcer, announced, this.#document, BUSY);
    }
    if (this.#left) return;
    this.busy.set(false);
    this.result.set(result);
    if (result.kind === 'failed') afterNextRender(() => this.summary()?.focus(), { injector: this.#injector });
  }
}
