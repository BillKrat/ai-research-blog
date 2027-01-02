// Assessed 2026-10-24 17:37 CT (Claude): automated scan for secrets, injection and unsafe patterns - no finding in this file. See docs/artifacts/Claude-2026-10-24-security-practices-patterns-review.md (ai-research-blog).
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { authInterceptor } from './auth.interceptor';

describe('authInterceptor', () => {
  let http: HttpClient;
  let controller: HttpTestingController;
  let router: Router;
  let auth: AuthService;

  beforeEach(() => {
    sessionStorage.clear();
    sessionStorage.setItem('auth.accessToken', 'tok');
    sessionStorage.setItem('auth.expiresAtUtc', new Date(Date.now() + 3_600_000).toISOString());
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpClient);
    controller = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => sessionStorage.clear());

  it('sends the token on a request', () => {
    http.get('/api/posts').subscribe();
    expect(controller.expectOne('/api/posts').request.headers.get('Authorization')).toBe('Bearer tok');
  });

  it('renews only an opted-in session, keeps its proof in memory, and revokes it on sign-out', () => {
    vi.useFakeTimers();
    try {
      const endpoint = '/api/auth/research-session';
      const expiresAtUtc = new Date(Date.now() + 60_000).toISOString();
      const endsAtUtc = new Date(Date.now() + 6 * 3_600_000).toISOString();
      auth.startResearchSession('typed password').subscribe();
      const start = controller.expectOne({ method: 'POST', url: endpoint });
      expect(start.request.body).toEqual({ password: 'typed password' });
      start.flush({ accessToken: 'research-token', expiresAtUtc, endsAtUtc, proof: 'tab-proof' });
      expect(JSON.stringify(sessionStorage)).not.toContain('tab-proof');
      expect(JSON.stringify(sessionStorage)).not.toContain('typed password');

      http.get('/api/posts').subscribe({ error: () => undefined });
      const oldRequest = controller.expectOne('/api/posts');
      vi.advanceTimersByTime(48_000);
      const renew = controller.expectOne({ method: 'POST', url: endpoint + '/renew' });
      expect(renew.request.headers.get('Authorization')).toBe('Bearer research-token');
      expect(renew.request.body).toEqual({ proof: 'tab-proof' });
      renew.flush({ accessToken: 'renewed', expiresAtUtc: new Date(Date.now() + 60_000).toISOString(), endsAtUtc });
      oldRequest.flush({}, { status: 401, statusText: 'Unauthorized' });
      expect(auth.accessToken()).toBe('renewed');
      expect(auth.researchEndsAt()).toBe(endsAtUtc);

      auth.logout();
      const end = controller.expectOne({ method: 'DELETE', url: endpoint });
      expect(end.request.headers.get('Authorization')).toBe('Bearer renewed');
      end.flush(null);
      expect(auth.accessToken()).toBeNull();
      expect(auth.researchEndsAt()).toBeNull();
      vi.advanceTimersByTime(120_000);
      controller.expectNone(endpoint + '/renew');
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves a request that carries its own Authorization alone (the setup token)', () => {
    http.get('/api/setup/sites', { headers: { Authorization: 'Bearer setup' } }).subscribe();
    expect(controller.expectOne('/api/setup/sites').request.headers.get('Authorization')).toBe('Bearer setup');
  });

  it('drops the sign-in and goes to the login page, remembering the page, when the server answers 401', async () => {
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    let failed = false;
    http.get('/api/posts').subscribe({ error: () => (failed = true) });

    controller.expectOne('/api/posts').flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(failed).toBe(true);
    expect(auth.accessToken()).toBeNull();
    expect(sessionStorage.getItem('auth.accessToken')).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/login'], { queryParams: { expired: 1, returnUrl: router.url } });
  });

  it('leaves a 401 from signing in alone (wrong credentials, not an expired sign-in)', () => {
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    http.post('/api/auth/token', {}).subscribe({ error: () => undefined });

    controller.expectOne('/api/auth/token').flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(navigate).not.toHaveBeenCalled();
  });

  it('sends the person to the password form, remembering the page, when the server says the password must be changed first', () => {
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    vi.spyOn(router, 'url', 'get').mockReturnValue('/admin/posts');
    http.get('/api/admin/posts').subscribe({ error: () => undefined });

    controller
      .expectOne('/api/admin/posts')
      .flush({ code: 'password_change_required' }, { status: 403, statusText: 'Forbidden' });

    expect(auth.mustChangePassword()).toBe(true);
    expect(auth.accessToken()).toBe('tok');
    expect(auth.takeReturnUrl()).toBe('/admin/posts');
    expect(navigate).toHaveBeenCalledWith(['/profile']);
  });

  it('does nothing about a 403 (signed in, just not allowed)', () => {
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    http.get('/api/roles').subscribe({ error: () => undefined });

    controller.expectOne('/api/roles').flush({}, { status: 403, statusText: 'Forbidden' });

    expect(auth.accessToken()).toBe('tok');
    expect(navigate).not.toHaveBeenCalled();
  });
});
