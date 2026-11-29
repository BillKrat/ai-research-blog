// Assessed 2026-10-24 17:37 CT (Claude): automated scan for secrets, injection and unsafe patterns - no finding in this file. See docs/artifacts/Claude-2026-10-24-security-practices-patterns-review.md (ai-research-blog).
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SiteService } from './site.service';

describe('SiteService', () => {
  beforeEach(() => {
    // the test runner has no browser storage of its own
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
  });

  afterEach(() => vi.unstubAllGlobals());

  function setup() {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    return { service: TestBed.inject(SiteService), http: TestBed.inject(HttpTestingController) };
  }

  it('starts with no name (never another one first), reads the settings once and then serves them from memory', () => {
    const { service, http } = setup();
    expect(service.settings().title).toBe('');

    service.get().subscribe();
    service.get().subscribe();
    http.expectOne((r) => r.url.endsWith('/api/public/site')).flush({ title: 'Adventures', tagline: 'Edge', postsPerPage: 5 });

    expect(service.settings()).toEqual({ title: 'Adventures', tagline: 'Edge', postsPerPage: 5 });
    http.expectNone((r) => r.url.endsWith('/api/public/site'));
  });

  it('starts with the name and tagline this browser last saw, and nothing else it saw', () => {
    const first = setup();
    first.service.get().subscribe();
    first.http
      .expectOne((r) => r.url.endsWith('/api/public/site'))
      .flush({ title: 'Adventures', tagline: 'Edge', postsPerPage: 5, trackingScriptUrl: 'https://stats.example.test/a.js' });
    TestBed.resetTestingModule();

    const { service } = setup();

    expect(service.settings()).toEqual({ title: 'Adventures', tagline: 'Edge', postsPerPage: 10 });
  });

  it('ignores a remembered value that is not a name and a tagline', () => {
    localStorage.setItem('adv.siteBrand', '{"title":7}');
    expect(setup().service.settings().title).toBe('');
    TestBed.resetTestingModule();
    localStorage.setItem('adv.siteBrand', 'not json');
    expect(setup().service.settings().title).toBe('');
  });

  it('falls back to a default name when the server fails and none was ever seen, and reads again after refresh', () => {
    const { service, http } = setup();
    service.get().subscribe();
    http.expectOne((r) => r.url.endsWith('/api/public/site')).flush('down', { status: 503, statusText: 'Unavailable' });
    expect(service.settings().title).toBe('AI Research Blog');
    expect(service.settings().postsPerPage).toBe(10);

    service.refresh();
    http.expectOne((r) => r.url.endsWith('/api/public/site')).flush({ title: 'Back', tagline: '', postsPerPage: 20 });

    expect(service.settings().title).toBe('Back');
  });
});
