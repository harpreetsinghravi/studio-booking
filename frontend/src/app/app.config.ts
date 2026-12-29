import { provideHttpClient, withInterceptors, withNoXsrfProtection } from '@angular/common/http';
import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { MatIconRegistry } from '@angular/material/icon';
import {
  TitleStrategy,
  provideRouter,
  withComponentInputBinding,
  withInMemoryScrolling,
  withRouterConfig,
} from '@angular/router';
import { client } from './api/client.gen';
import { provideHeyApiClient } from './api/client/client.gen';
import { routes } from './app.routes';
import { AuthStore } from './core/auth/auth-store';
import { watchClosureDoubt } from './core/auth/leave-closed-account';
import { forgetExpiredClass } from './core/auth/return-class';
import { watchSessionOnReturn } from './core/auth/session-return';
import { correlationIdInterceptor } from './core/http/correlation-id-interceptor';
import { csrfInterceptor } from './core/http/csrf-interceptor';
import { errorInterceptor } from './core/http/error-interceptor';
import { AppTitleStrategy } from './core/layout/app-title-strategy';
import { focusClickedControls } from './core/layout/focus-clicked-control';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled' }),
      // A refused Back ("Keep editing") returns to the entry it left instead of writing over another one (E-05).
      withRouterConfig({ canceledNavigationResolution: 'computed' }),
    ),
    // Fetch is the default backend in v22 (no withFetch()). csrfInterceptor owns the XSRF header: Angular's own XSRF
    // interceptor runs first and throws on a damaged cookie, so it is off.
    provideHttpClient(
      withInterceptors([correlationIdInterceptor, csrfInterceptor, errorInterceptor]),
      withNoXsrfProtection(),
    ),
    provideHeyApiClient(client), // generated client uses Angular's HttpClient (ADR-010)
    { provide: TitleStrategy, useExisting: AppTitleStrategy },
    provideAppInitializer(() => {
      // mat-ligature-font + fontIcon renders the ligature via CSS, so icon names never become DOM text
      // (keeps accessible names clean: axe label-content-name-mismatch).
      inject(MatIconRegistry).setDefaultFontSetClass('material-symbols-outlined', 'mat-ligature-font');
    }),
    provideAppInitializer(focusClickedControls),
    provideAppInitializer(() => inject(AuthStore).init()),
    provideAppInitializer(watchSessionOnReturn),
    provideAppInitializer(watchClosureDoubt),
    provideAppInitializer(forgetExpiredClass),
  ],
};
