import { provideHttpClient, withInterceptors, withXsrfConfiguration } from '@angular/common/http';
import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { MatIconRegistry } from '@angular/material/icon';
import { TitleStrategy, provideRouter, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';
import { client } from './api/client.gen';
import { provideHeyApiClient } from './api/client/client.gen';
import { routes } from './app.routes';
import { AuthStore } from './core/auth/auth-store';
import { correlationIdInterceptor } from './core/http/correlation-id-interceptor';
import { csrfInterceptor } from './core/http/csrf-interceptor';
import { errorInterceptor } from './core/http/error-interceptor';
import { AppTitleStrategy } from './core/layout/app-title-strategy';
import { focusClickedControls } from './core/layout/focus-clicked-control';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'enabled' })),
    // Fetch is the default backend in v22 (no withFetch()). XSRF names stated explicitly (Spring Security defaults).
    provideHttpClient(
      withInterceptors([correlationIdInterceptor, csrfInterceptor, errorInterceptor]),
      withXsrfConfiguration({ cookieName: 'XSRF-TOKEN', headerName: 'X-XSRF-TOKEN' }),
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
  ],
};
