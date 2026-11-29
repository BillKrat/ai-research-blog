// Assessed 2026-10-24 17:37 CT (Claude): automated scan for secrets, injection and unsafe patterns - no finding in this file. See docs/artifacts/Claude-2026-10-24-security-practices-patterns-review.md (ai-research-blog).
import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { API_BASE_URL } from '../api-base-url';
import { AuthService } from '../services/auth.service';

export const correlationHeader = 'X-Correlation-Id';

/** A new id for one request: 32 hex characters, the same shape the server mints, so the two are indistinguishable in the logs. */
export function newCorrelationId(): string {
  // crypto.randomUUID exists only on secure pages (https or localhost); a site on its temporary http address has getRandomValues but not randomUUID.
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replaceAll('-', '');
  }

  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Gives a request to our API its own correlation id. The server puts that id on every log line and exception record the
 * request produces and echoes it back, so anything a user sees go wrong can be traced to its logs from the id alone. A
 * visitor's read carries none: a header of our own would make the browser ask the API's permission before every such
 * call, and the server mints and echoes an id for it anyway. Requests that already carry one are left alone; other sites
 * are never sent it.
 */
export const correlationInterceptor: HttpInterceptorFn = (req, next) => {
  // the base is '' in development (same origin, proxied), where our requests are the relative ones.
  const apiUrl = inject(API_BASE_URL);
  const isOurApi = apiUrl ? req.url.startsWith(apiUrl) : req.url.startsWith('/');
  if (!isOurApi || req.headers.has(correlationHeader)) {
    return next(req);
  }

  const read = req.method === 'GET' || req.method === 'HEAD';
  if (read && !inject(AuthService).accessToken()) {
    return next(req);
  }

  return next(req.clone({ setHeaders: { [correlationHeader]: newCorrelationId() } }));
};
