import { Directive } from '@angular/core';

/**
 * The one email input of the app (sign-in, forgot password, invite, sign-up). It stays a text input with an email
 * keyboard: a `type="email"` field trims what it reports, so spaces typed before an address send the caret to the start
 * (OI-E2), and Chromium turns an accented domain into its `xn--` form, which Firefox and WebKit don't (OI-E1). Here
 * every browser hands over what was typed, and the same rules judge it (`emailAddress`).
 */
@Directive({
  selector: 'input[appEmailInput]',
  host: { inputmode: 'email', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' },
})
export class EmailInput {}
