import { Pipe, PipeTransform } from '@angular/core';
import { StudioDateFormat, formatStudioDate } from './studio-date';

/** `{{ retryAt | studioDate: 'time' }}` → "9:19 AM EST". Pure; the zone is the studio's, never the browser's. */
@Pipe({ name: 'studioDate' })
export class StudioDatePipe implements PipeTransform {
  transform(value: string | Date | null | undefined, format: StudioDateFormat = 'full'): string {
    return formatStudioDate(value, format);
  }
}
