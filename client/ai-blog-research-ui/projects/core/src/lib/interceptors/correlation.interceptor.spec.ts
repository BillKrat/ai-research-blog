// Assessed 2026-10-24 17:37 CT (Claude): automated scan for secrets, injection and unsafe patterns - no finding in this file. See docs/artifacts/Claude-2026-10-24-security-practices-patterns-review.md (ai-research-blog).
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { correlationHeader, correlationInterceptor, newCorrelationId } from './correlation.interceptor';

describe('correlationInterceptor', () => {
  let http: HttpClient;
  let controller: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([correlationInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpClient);
    controller = TestBed.inject(HttpTestingController);
  });

  /** A signed-in tab: the token is read from the browser's session storage when the sign-in service is first used. */
  function signIn(): void {
    sessionStorage.setItem('auth.accessToken', 'token');
  }

  afterEach(() => sessionStorage.clear());

  it('adds nothing to a visitor read, so the browser sends it without first asking permission', () => {
    http.get('/api/public/menu').subscribe();
    http.head('/api/public/menu').subscribe();

    const sent = controller.match('/api/public/menu').map((request) => request.request.headers.has(correlationHeader));
    expect(sent).toEqual([false, false]);
  });

  it('gives a write its id even when nobody is signed in', () => {
    http.post('/api/public/contact', {}).subscribe();

    expect(controller.expectOne('/api/public/contact').request.headers.get(correlationHeader)).toMatch(/^[0-9a-f]{32}$/);
  });

  it('gives each request to our API its own 32-character id', () => {
    signIn();
    http.get('/api/health').subscribe();
    http.get('/api/health').subscribe();

    const ids = controller.match('/api/health').map((request) => request.request.headers.get(correlationHeader));
    expect(ids[0]).toMatch(/^[0-9a-f]{32}$/);
    expect(ids[1]).toMatch(/^[0-9a-f]{32}$/);
    expect(ids[0]).not.toBe(ids[1]);
  });

  it('still gives an id on a plain-http page, where the browser has no crypto.randomUUID (a temporary host address)', () => {
    signIn();
    const original = crypto.randomUUID;
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
    try {
      http.get('/api/health').subscribe();
      http.get('/api/health').subscribe();

      const ids = controller.match('/api/health').map((request) => request.request.headers.get(correlationHeader));
      expect(ids[0]).toMatch(/^[0-9a-f]{32}$/);
      expect(ids[0]).not.toBe(ids[1]);
      expect(newCorrelationId()).toMatch(/^[0-9a-f]{32}$/);
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { value: original, configurable: true });
    }
  });

  it('keeps an id the caller already set', () => {
    http.get('/api/health', { headers: { [correlationHeader]: 'mine-1' } }).subscribe();

    expect(controller.expectOne('/api/health').request.headers.get(correlationHeader)).toBe('mine-1');
  });

  it('does not send the id to another site', () => {
    http.get('https://example.com/x').subscribe();

    expect(controller.expectOne('https://example.com/x').request.headers.has(correlationHeader)).toBe(false);
  });
});
