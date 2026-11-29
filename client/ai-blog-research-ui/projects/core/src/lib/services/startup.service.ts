import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, race, shareReplay, take, timer } from 'rxjs';
import { API_BASE_URL } from '../api-base-url';
import { AuthService } from './auth.service';

/** The longest the first draw waits for the answer; after it the page draws and the answer is used when it comes. */
export const STARTUP_WAIT_MS = 2_500;

/** How long after it arrives the answer still stands in for its routes. It is for the first screen only. */
export const STARTUP_FRESH_MS = 10_000;

/** The routes the API's start-up answer stands in for. A read of one of these waits for that answer; every other read goes straight out. */
const STARTUP_ROUTES: ReadonlySet<string> = new Set([
  '/api/public/site',
  '/api/public/labels',
  '/api/public/menu',
  '/api/public/home',
  '/api/public/contact',
  '/api/public/widgets/header',
  '/api/public/widgets/left',
  '/api/public/widgets/right',
  '/api/public/widgets/footer',
  '/api/runtime',
  '/api/setup/status',
]);

interface Held {
  answers: Record<string, unknown>;
  arrived: number;
}

/**
 * Everything the first screen needs, asked for in one call (<c>GET /api/public/startup</c>) before the app draws, so it appears whole instead of piece by
 * piece. The services keep asking their own routes; the start-up interceptor answers those reads from here while the answer is fresh. If the call fails
 * (an older API, an address with no site) every read simply goes to its route.
 */
@Injectable({ providedIn: 'root' })
export class StartupService {
  private readonly apiUrl = inject(API_BASE_URL);
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private answer: Observable<Held | null> | null = null;
  private askedFor: string | null = null;

  /** Asks once. Completes when the answer (or the failure) has arrived, or after <paramref name="waitMs"/>; the call itself carries on. */
  start(waitMs = STARTUP_WAIT_MS): Observable<void> {
    this.askedFor = this.auth.accessToken();
    this.answer = this.http.get<{ answers?: unknown }>(`${this.apiUrl}/api/public/startup`).pipe(
      map((body) => {
        const answers = body?.answers;
        return answers !== null && typeof answers === 'object' && !Array.isArray(answers)
          ? { answers: answers as Record<string, unknown>, arrived: Date.now() }
          : null;
      }),
      catchError(() => of(null)),
      shareReplay(1),
    );
    return race(this.answer, timer(waitMs)).pipe(
      take(1),
      map(() => undefined),
    );
  }

  /**
   * For a read of one of the start-up routes: what to answer it with (null: ask the route after all). Undefined when this read has nothing to wait for:
   * start-up never ran, another address, a different sign-in than the answer was read for, or the answer was discarded.
   */
  answerFor(url: string): Observable<{ body: unknown } | null> | undefined {
    if (this.answer === null || !url.startsWith(this.apiUrl)) {
      return undefined;
    }

    const route = url.slice(this.apiUrl.length);
    if (!STARTUP_ROUTES.has(route) || this.auth.accessToken() !== this.askedFor) {
      return undefined;
    }

    return this.answer.pipe(
      take(1),
      map((held) =>
        held !== null && this.answer !== null && Date.now() - held.arrived < STARTUP_FRESH_MS && Object.hasOwn(held.answers, route)
          ? { body: structuredClone(held.answers[route]) }
          : null,
      ),
    );
  }

  /** Something is being written: what was read at start-up no longer stands in for anything. */
  discard(): void {
    this.answer = null;
  }
}
