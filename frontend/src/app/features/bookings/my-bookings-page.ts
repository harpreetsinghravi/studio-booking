import { Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { SystemMessage } from '../../shared/ui/system-message/system-message';

/** `/my/bookings` before booking opens (AC-17.1, AC-17.3). SCR-08's lists arrive in increment 2c. */
@Component({
  selector: 'app-my-bookings-page',
  imports: [SystemMessage, MatButtonModule, RouterLink],
  template: `
    <app-system-message
      heading="My bookings"
      message="Online booking isn’t open yet, so you have no bookings. They will be listed here."
    >
      <a matButton="filled" routerLink="/">See the schedule</a>
    </app-system-message>
  `,
})
export class MyBookingsPage {}
