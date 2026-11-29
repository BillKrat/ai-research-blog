import { HttpBackend, HttpEvent, HttpRequest, HttpResponse } from '@angular/common/http';
import { ApplicationRef } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { Observable, delay, of } from 'rxjs';
import { App } from './app';
import { appConfig } from './app.config';

// Mermaid draws with real layout measurements, which jsdom cannot give.
vi.mock('mermaid', () => ({ default: { initialize: vi.fn(), run: vi.fn().mockResolvedValue(undefined) } }));

const ANSWERS = {
  '/api/public/site': { title: 'Welcome!', tagline: 'Development site', postsPerPage: 10 },
  '/api/setup/status': { host: 'localhost', needsSetup: false },
  '/api/public/labels': { language: 'en', labels: {} },
  '/api/runtime': { liveData: false },
  '/api/public/menu': [{ title: 'Guide', slug: 'guide', children: [] }],
  '/api/public/home': { title: 'Front page', slug: 'front', content: 'Hello', description: null, datePublished: null, parentTitle: null, parentSlug: null },
  '/api/public/contact': { enabled: false, intro: '' },
  '/api/public/widgets/header': [],
  '/api/public/widgets/left': [],
  '/api/public/widgets/right': [{ id: '1', widgetKey: 'text', title: 'A widget', html: '<p>inside</p>' }],
  '/api/public/widgets/footer': [],
};

/** Stands in for the network: remembers every address asked and answers the start-up call a moment later, as a server would. */
class Network implements HttpBackend {
  readonly asked: string[] = [];

  handle(req: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
    this.asked.push(req.url);
    const body = req.url.endsWith('/api/public/startup') ? { answers: ANSWERS } : null;
    return of(new HttpResponse({ url: req.url, status: 200, body })).pipe(delay(20));
  }
}

/** The application as it is really configured and started: a visitor's first screen is one call to the API, drawn complete. */
describe('The first screen', () => {
  let app: ApplicationRef | null = null;

  beforeEach(() => {
    sessionStorage.clear();
    document.body.innerHTML = '<app-root></app-root>';
  });

  afterEach(() => {
    app?.destroy();
    app = null;
    document.body.innerHTML = '';
  });

  it('asks the API once, and has the name, the menu, the front page and the widgets as soon as it appears', async () => {
    const network = new Network();

    app = await bootstrapApplication(App, { providers: [...appConfig.providers, { provide: HttpBackend, useValue: network }] });
    await app.whenStable();

    const text = document.body.textContent ?? '';
    for (const expected of ['Welcome!', 'Development site', 'Guide', 'Front page', 'A widget', 'inside']) {
      expect(text).toContain(expected);
    }
    expect(document.title).toBe('Welcome!');
    expect(network.asked).toEqual(['/api/public/startup']);
  });
});
