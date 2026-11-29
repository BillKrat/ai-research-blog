// Assessed 2026-10-24 17:37 CT (Claude): automated scan for secrets, injection and unsafe patterns - no finding in this file. See docs/artifacts/Claude-2026-10-24-security-practices-patterns-review.md (ai-research-blog).
import { ApplicationConfig, ErrorHandler, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter, withEnabledBlockingInitialNavigation } from '@angular/router';
import { provideMarkdown } from 'ngx-markdown';
import { routes } from './app.routes';
import { API_BASE_URL, apiProblemInterceptor, authInterceptor, actingTenantInterceptor, ClientErrorHandler, StartupService, correlationInterceptor, startupInterceptor, timeoutInterceptor } from '@adventures/core';
import { environment } from '../environments/environment';
import { serverErrorInterceptor } from '@adventures/core';

export const appConfig: ApplicationConfig = {
  providers: [
    // the one place the app's own environment file is read: everything below gets the address by injection
    { provide: API_BASE_URL, useValue: environment.apiUrl },
    provideBrowserGlobalErrorListeners(),
    // the first address (and its lazily loaded screen) is ready before the page draws, so it appears whole
    provideRouter(routes, withEnabledBlockingInitialNavigation()),
    provideHttpClient(withInterceptors([startupInterceptor, correlationInterceptor, authInterceptor, actingTenantInterceptor, serverErrorInterceptor, apiProblemInterceptor, timeoutInterceptor])),
    provideAnimationsAsync(),
    { provide: ErrorHandler, useClass: ClientErrorHandler },
    provideMarkdown(),
    // everything the first screen needs, in one call, before the first draw (with a time limit)
    provideAppInitializer(() => inject(StartupService).start()),
  ]
};
