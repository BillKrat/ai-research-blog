import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { BehaviorSubject, NEVER, of } from 'rxjs';
import { AuthService, EmailVerificationService, ProfileService } from '@adventures/core';
import { Profile } from './profile';

/** "Change password" in the account menu goes to /profile#password: the page must land on that form. */
describe('Profile password link', () => {
  async function open(fragment: string | null) {
    const scrolled: string[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.id);
    };
    const where = new BehaviorSubject<string | null>(fragment);
    const model = {
      contractVersion: 1,
      schema: { schemaIri: 'urn:user', fields: [] },
      entity: { entityId: 'u1', values: {}, display: {} },
      lookups: {},
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { fragment: where.asObservable() } },
        { provide: AuthService, useValue: { mustChangePassword: signal(false) } },
        { provide: ProfileService, useValue: { getMyRights: () => of({ rights: [] }), getMyProfile: () => of(model) } },
        { provide: EmailVerificationService, useValue: { status: () => NEVER } },
      ],
    });
    const fixture = TestBed.createComponent(Profile);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return {
      scrolled,
      where,
      fixture,
      done: () => (Element.prototype.scrollIntoView = original),
    };
  }

  it('lands on the password form when the address asks for it, once the page has loaded', async () => {
    const { scrolled, done } = await open('password');
    done();

    expect(scrolled).toContain('password');
  });

  it('stays at the top otherwise, and moves when the link is chosen while the page is already open', async () => {
    const { scrolled, where, fixture, done } = await open(null);
    expect(scrolled).toEqual([]);

    where.next('password');
    fixture.detectChanges();
    done();

    expect(scrolled).toEqual(['password']);
  });
});
