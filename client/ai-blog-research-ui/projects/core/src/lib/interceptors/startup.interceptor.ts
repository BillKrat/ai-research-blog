import { HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { mergeMap, of } from 'rxjs';
import { StartupService } from '../services/startup.service';

/**
 * Answers the first screen's reads from the one start-up call (see <see cref="StartupService"/>), as the route would: its body, or 204 No Content for an
 * empty part. Any write discards what was read. Register it first, so a read answered here is never given headers or sent.
 */
export const startupInterceptor: HttpInterceptorFn = (req, next) => {
  const startup = inject(StartupService);
  if (req.method !== 'GET') {
    startup.discard();
    return next(req);
  }

  const held = startup.answerFor(req.urlWithParams);
  if (held === undefined) {
    return next(req);
  }

  return held.pipe(
    mergeMap((hit) => (hit === null ? next(req) : of(new HttpResponse({ url: req.url, status: hit.body === null ? 204 : 200, body: hit.body })))),
  );
};
