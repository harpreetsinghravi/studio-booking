import { Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { SystemMessage } from '../../shared/ui/system-message/system-message';

/** `/my/bookings` until SCR-08's lists arrive in increment 2c (AC-17.1, AC-17.3). */
@Component({
  selector: 'app-my-bookings-page',
  imports: [SystemMessage, MatButtonModule, RouterLink],
  template: `
    <app-system-message
      heading="My bookings"
      message="Your bookings aren’t listed here yet. Each one is confirmed by email, and a class’s page shows whether you’ve booked it. To cancel, call the studio."
    >
      <a matButton="filled" routerLink="/">See the schedule</a>
    </app-system-message>
  `,
})
export class MyBookingsPage {}
