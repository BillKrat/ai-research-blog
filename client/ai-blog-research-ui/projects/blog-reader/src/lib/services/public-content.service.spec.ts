import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { PublicContentService } from './public-content.service';

describe('PublicContentService front page', () => {
  function setup() {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    return { service: TestBed.inject(PublicContentService), http: TestBed.inject(HttpTestingController) };
  }
  const home = (r: { url: string }) => r.url.endsWith('/api/public/home');

  it('asks once when the menu and the page want it at the same moment', () => {
    const { service, http } = setup();
    const answers: unknown[] = [];
    service.home().subscribe((page) => answers.push(page));
    service.home().subscribe((page) => answers.push(page));

    http.expectOne(home).flush({ title: 'Front' });

    expect(answers).toEqual([{ title: 'Front' }, { title: 'Front' }]);
  });

  it('asks again once that answer has arrived, and after a failure', () => {
    const { service, http } = setup();
    service.home().subscribe({ error: () => undefined });
    http.expectOne(home).flush('down', { status: 500, statusText: 'Error' });
    service.home().subscribe();
    http.expectOne(home).flush(null);

    service.home().subscribe();

    http.expectOne(home);
  });
});
