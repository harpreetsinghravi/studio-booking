import { Component, computed, input } from '@angular/core';

/** An email address that may break after its "@" and nowhere else unless it must (320px at 200% text). */
@Component({
  selector: 'app-email-text',
  template: `{{ parts().local }}<wbr />{{ parts().domain }}`,
})
export class EmailText {
  readonly email = input.required<string>();
  protected readonly parts = computed(() => {
    const email = this.email();
    const at = email.indexOf('@') + 1;
    return { local: email.slice(0, at), domain: email.slice(at) };
  });
}
