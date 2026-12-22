import { Service, computed } from '@angular/core';
import { getStudioResource } from '../../api/@angular/common.gen';
import { APP_NAME } from '../app-info';

/** The studio's name and contact details for the shells (public, `GET /studio`). */
@Service()
export class StudioStore {
  readonly studio = getStudioResource(() => ({}));
  /** Falls back to the built-in name until (or unless) the API answers, so titles and headers never go blank. */
  readonly name = computed(() => (this.studio.hasValue() ? this.studio.value().name : APP_NAME));
  readonly details = computed(() => (this.studio.hasValue() ? this.studio.value() : null));
}
