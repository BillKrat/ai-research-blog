import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from '../api-base-url';
import { startupInterceptor } from '../interceptors/startup.interceptor';
import { AuthService } from './auth.service';
import { STARTUP_FRESH_MS, StartupService } from './startup.service';

describe('start-up answer', () => {
  const api = 'https://api.example.test';
  const startupUrl = `${api}/api/public/startup`;
  const siteUrl = `${api}/api/public/site`;
  const homeUrl = `${api}/api/public/home`;

  let http: HttpClient;
  let controller: HttpTestingController;
  let startup: StartupService;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([startupInterceptor])), provideHttpClientTesting(), { provide: API_BASE_URL, useValue: api }],
    });
    http = TestBed.inject(HttpClient);
    controller = TestBed.inject(HttpTestingController);
    startup = TestBed.inject(StartupService);
  });

  afterEach(() => vi.useRealTimers());

  function start(): { done: boolean } {
    const state = { done: false };
    startup.start().subscribe(() => (state.done = true));
    return state;
  }

  const answers = () => ({ answers: { '/api/public/site': { title: 'Adventures' }, '/api/public/home': null } });

  function read(url: string): { body?: unknown; status?: number } {
    const result: { body?: unknown; status?: number } = {};
    http.get(url, { observe: 'response' }).subscribe((r) => Object.assign(result, { body: r.body, status: r.status }));
    return result;
  }

  it('is not used at all until it is started', () => {
    read(siteUrl);

    controller.expectOne(siteUrl);
    controller.expectNone(startupUrl);
  });

  it('answers the routes it holds without asking them', () => {
    start();
    controller.expectOne(startupUrl).flush(answers());

    const site = read(siteUrl);
    const again = read(siteUrl);

    expect(site).toEqual({ body: { title: 'Adventures' }, status: 200 });
    expect(again.body).toEqual({ title: 'Adventures' });
    controller.expectNone(siteUrl);
  });

  it('answers an empty part as the route would: 204 No Content', () => {
    start();
    controller.expectOne(startupUrl).flush(answers());

    expect(read(homeUrl)).toEqual({ body: null, status: 204 });
    controller.expectNone(homeUrl);
  });

  it('hands every reader its own copy, so one cannot change what another sees', () => {
    start();
    controller.expectOne(startupUrl).flush(answers());

    (read(siteUrl).body as { title: string }).title = 'changed';

    expect(read(siteUrl).body).toEqual({ title: 'Adventures' });
  });

  it('makes a read that arrives first wait for the answer instead of asking twice', () => {
    start();

    const site = read(siteUrl);
    controller.expectNone(siteUrl);
    controller.expectOne(startupUrl).flush(answers());

    expect(site.body).toEqual({ title: 'Adventures' });
    controller.expectNone(siteUrl);
  });

  it('asks the route when the answer left that part out', () => {
    start();
    controller.expectOne(startupUrl).flush(answers());

    read(`${api}/api/public/menu`);

    controller.expectOne(`${api}/api/public/menu`);
  });

  it('asks the routes themselves when the start-up call fails (an older API, or an address with no site)', () => {
    const state = start();
    const waiting = read(siteUrl);
    controller.expectOne(startupUrl).flush('no', { status: 404, statusText: 'Not Found' });
    read(homeUrl);

    expect(state.done).toBe(true);
    controller.expectOne(siteUrl).flush({ title: 'From the route' });
    expect(waiting.body).toEqual({ title: 'From the route' });
    controller.expectOne(homeUrl);
  });

  it('asks the routes themselves when the answer is not the expected shape (a web server answering a page)', () => {
    start();
    controller.expectOne(startupUrl).flush({ nonsense: true });

    read(siteUrl);

    controller.expectOne(siteUrl);
  });

  it('never answers an address it does not know, a read with a query, or another site', () => {
    start();
    controller.expectOne(startupUrl).flush({ answers: { '/api/public/posts': { total: 1 }, '/api/public/site': {} } });

    read(`${api}/api/public/posts`);
    read(`${siteUrl}?x=1`);
    read('https://example.com/api/public/site');

    controller.expectOne(`${api}/api/public/posts`);
    controller.expectOne(`${siteUrl}?x=1`);
    controller.expectOne('https://example.com/api/public/site');
  });

  it('is only for the first screen: after a short while every read asks again', () => {
    vi.useFakeTimers();
    start();
    controller.expectOne(startupUrl).flush(answers());

    vi.advanceTimersByTime(STARTUP_FRESH_MS);
    read(siteUrl);

    controller.expectOne(siteUrl);
  });

  it('is forgotten as soon as anything is written', () => {
    start();
    controller.expectOne(startupUrl).flush(answers());

    http.post(`${api}/api/settings`, {}).subscribe();
    read(siteUrl);

    controller.expectOne(`${api}/api/settings`);
    controller.expectOne(siteUrl);
  });

  it('is not used once the person signed in or out differs from the one it was read for', () => {
    sessionStorage.setItem('auth.accessToken', 'token');
    sessionStorage.setItem('auth.expiresAtUtc', new Date(Date.now() + 60_000).toISOString());
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([startupInterceptor])), provideHttpClientTesting(), { provide: API_BASE_URL, useValue: api }],
    });
    http = TestBed.inject(HttpClient);
    controller = TestBed.inject(HttpTestingController);
    startup = TestBed.inject(StartupService);
    start();
    controller.expectOne(startupUrl).flush(answers());

    TestBed.inject(AuthService).logout();
    read(siteUrl);

    controller.expectOne(siteUrl);
  });

  it('lets the page draw after a time limit, and still uses the answer when it comes', () => {
    vi.useFakeTimers();
    const state = start();
    expect(state.done).toBe(false);

    vi.advanceTimersByTime(2_500);

    expect(state.done).toBe(true);
    const site = read(siteUrl);
    controller.expectOne(startupUrl).flush(answers());
    expect(site.body).toEqual({ title: 'Adventures' });
  });
});
