// Assessed 2026-10-24 17:37 CT (Claude): automated scan for secrets, injection and unsafe patterns - no finding in this file. See docs/artifacts/Claude-2026-10-24-security-practices-patterns-review.md (ai-research-blog).
import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';

/**
 * Attaches the current JWT (if any) as a Bearer token on outgoing requests. When the server answers 401 to a request that carried
 * the token, the sign-in has expired (or was revoked): the stored sign-in is dropped and the person is sent to /login with a note
 * and the page they were on, instead of a page whose clicks silently do nothing. Signing in itself (a 401 there means wrong
 * credentials) is left alone.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const token = authService.accessToken();

  // A request that already carries its own Authorization (the setup page sends a setup token) is left as it is.
  if (!token || req.headers.has('Authorization')) {
    return next(req);
  }

  return next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } })).pipe(
    catchError((error) => {
      if (error instanceof HttpErrorResponse && error.status === 401 && token === authService.accessToken() && !req.url.includes('/api/auth/token')) {
        const returnUrl = router.url;
        authService.logout();
        if (!returnUrl.startsWith('/login')) {
          void router.navigate(['/login'], { queryParams: { expired: 1, returnUrl } });
        }
      }
      if (error instanceof HttpErrorResponse && error.status === 403 && token === authService.accessToken() && error.error?.code === 'password_change_required') {
        // The password must be changed before anything else: hold the person to the profile page and bring them back to this page afterwards.
        const returnUrl = router.url;
        authService.requirePasswordChange();
        if (!returnUrl.startsWith('/profile')) {
          authService.rememberReturnUrl(returnUrl);
          void router.navigate(['/profile']);
        }
      }
      return throwError(() => error);
    }),
  );
};
