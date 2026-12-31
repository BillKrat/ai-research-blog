// Assessed 2026-10-24 17:37 CT (Claude): automated scan for secrets, injection and unsafe patterns - no finding in this file. See docs/artifacts/Claude-2026-10-24-security-practices-patterns-review.md (ai-research-blog).
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { AdminEntity } from './admin-entity';

const blank = {
  contractVersion: 1,
  schema: { schemaIri: 'urn:page', fields: [{ name: 'Title', type: 'String', isRequired: true, label: 'Title', order: 1 }] },
  entity: { entityId: '', values: { Title: null } },
};
const saved = { ...blank, entity: { entityId: 'p1', values: { Title: 'Home' } } };

describe('AdminEntity', () => {
  function setup(): { params: BehaviorSubject<ReturnType<typeof convertToParamMap>>; http: HttpTestingController; component: AdminEntity; fixture: ReturnType<typeof TestBed.createComponent<AdminEntity>> } {
    const params = new BehaviorSubject(convertToParamMap({ id: 'new' }));
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: { navigate: vi.fn().mockResolvedValue(true), getCurrentNavigation: () => null } },
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: { snapshot: { data: { collection: '/api/pages', title: 'Pages' } }, paramMap: params.asObservable() } },
      ],
    });
    const fixture = TestBed.createComponent(AdminEntity);
    fixture.detectChanges();
    return { params, http: TestBed.inject(HttpTestingController), component: fixture.componentInstance, fixture };
  }

  it('opens the blank form for "new" and creates once', () => {
    const { http, component } = setup();
    http.expectOne((r) => r.url.endsWith('/api/pages/new')).flush(blank);

    (component as unknown as { onSave(v: Record<string, string | null>): void }).onSave({ Title: 'Home' });
    const post = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/pages'));
    expect(post.request.body).toEqual({ entityId: '', values: { Title: 'Home' } });
    post.flush(saved);
  });

  it('reloads for the created entity when only the id changes, so a second Save updates it instead of creating a duplicate', () => {
    const { params, http, component } = setup();
    http.expectOne((r) => r.url.endsWith('/api/pages/new')).flush(blank);
    (component as unknown as { onSave(v: Record<string, string | null>): void }).onSave({ Title: 'Home' });
    http.expectOne((r) => r.method === 'POST').flush(saved);

    // the router moves to /admin/pages/p1: the same component instance stays alive and only the param changes
    params.next(convertToParamMap({ id: 'p1' }));
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/pages/p1')).flush(saved);

    (component as unknown as { onSave(v: Record<string, string | null>): void }).onSave({ Title: 'Home 2' });
    const put = http.expectOne((r) => r.url.endsWith('/api/pages/p1'));
    expect(put.request.method).toBe('PUT');
    put.flush(saved);
    http.expectNone((r) => r.method === 'POST');
  });

  it('offers a Publish eye on an entity whose published flag is a plain field (a page), which flips the flag and saves', () => {
    const { params, http, fixture } = setup();
    http.expectOne((r) => r.url.endsWith('/api/pages/new')).flush(blank);
    params.next(convertToParamMap({ id: 'p1' }));
    const page = {
      contractVersion: 1,
      schema: {
        schemaIri: 'urn:page',
        fields: [
          { name: 'Title', type: 'String', isRequired: true, label: 'Title', order: 1 },
          { name: 'IsPublished', type: 'bool', isRequired: false, label: 'Published', order: 2 },
        ],
      },
      entity: { entityId: 'p1', values: { Title: 'Disclaimer', IsPublished: 'false' } },
    };
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/pages/p1')).flush(page);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const eye = root.querySelector('button[aria-label="Publish"]') as HTMLButtonElement;

    expect(eye).not.toBeNull();
    eye.click();

    const put = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/api/pages/p1'));
    expect(put.request.body.values.IsPublished).toBe('true');
    expect(put.request.body.values.Title).toBe('Disclaimer');
  });

  it('has no Publish eye on a post, which has a server publish action of its own', () => {
    const { params, http, fixture } = setup();
    http.expectOne((r) => r.url.endsWith('/api/pages/new')).flush(blank);
    params.next(convertToParamMap({ id: 'p2' }));
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/pages/p2')).flush({
      contractVersion: 1,
      schema: { schemaIri: 'urn:post', fields: [{ name: 'IsPublished', type: 'bool', isRequired: false, label: 'Published', order: 1, isReadOnly: true }] },
      entity: { entityId: 'p2', values: { IsPublished: 'false' } },
      actions: [{ name: 'publish', label: 'Publish', link: '/api/posts/p2/publish' }],
    });
    fixture.detectChanges();
    const eyes = (fixture.nativeElement as HTMLElement).querySelectorAll('adv-page-header button[aria-label="Publish"]');

    expect(eyes.length).toBe(1);   // the server action only, not a second button
  });

  it('repeats the action buttons at the end of the page, and the bottom Save saves the same form', () => {
    const { params, http, fixture } = setup();
    http.expectOne((r) => r.url.endsWith('/api/pages/new')).flush(blank);
    params.next(convertToParamMap({ id: 'p1' }));
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/pages/p1')).flush({ ...blank, entity: { entityId: 'p1', values: { Title: 'Home' } } });
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    const bars = root.querySelectorAll('[role="toolbar"]');
    expect(bars.length).toBe(2);
    expect(bars[1].querySelectorAll('button').length).toBe(bars[0].querySelectorAll('button').length);

    (bars[1].querySelector('button[aria-label="Save"]') as HTMLButtonElement).click();
    const put = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/api/pages/p1'));
    expect(put.request.body.values.Title).toBe('Home');
    http.expectNone((r) => r.method === 'POST');
  });

  it('goes back to the list when an action such as Apply revision removes the entry (the refresh answers 404)', () => {
    const { http, component } = setup();
    http.expectOne((r) => r.url.endsWith('/api/pages/new')).flush(blank);
    const navigate = TestBed.inject(Router).navigate as ReturnType<typeof vi.fn>;
    (component as unknown as { reload(): void }).reload();
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/pages/new')).flush('gone', { status: 404, statusText: 'Not Found' });

    expect(navigate).toHaveBeenCalledWith(['/admin', 'pages']);
  });

  it('shows the password an action hands back once, and clears it when done', () => {
    const { params, http, component, fixture } = setup();
    http.expectOne((r) => r.url.endsWith('/api/pages/new')).flush(blank);
    params.next(convertToParamMap({ id: 'p1' }));
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/pages/p1')).flush(saved);

    const run = component as unknown as {
      runAction(action: { name: string; label: string; link: string }): void;
      oneTimeLogin(): { username: string; password: string } | null;
      closeOneTime(): void;
    };
    run.runAction({ name: 'set-password', label: 'Set password', link: '/api/users/p1/set-password' });
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/users/p1/set-password')).flush({ username: 'test-editor', password: 'abc123XYZ789qwertyui', accountCreated: true });
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/pages/p1')).flush(saved);
    fixture.detectChanges();

    expect(run.oneTimeLogin()).toEqual({ username: 'test-editor', password: 'abc123XYZ789qwertyui' });
    expect((fixture.nativeElement as HTMLElement).querySelector('.admin-entity__onetime code')?.textContent).toBe('abc123XYZ789qwertyui');

    run.closeOneTime();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.admin-entity__onetime')).toBeNull();
  });

  it('only abandons after confirmation with a reason, preserves the reason on failure, and refreshes on success', () => {
    const { http, fixture } = setup();
    const abandon = { name: 'abandon', label: 'Abandon', link: '/api/collaboration/p1/abandon' };
    http.expectOne((r) => r.url.endsWith('/api/pages/new')).flush({ ...saved, actions: [abandon] });
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('button[aria-label="Abandon"]')!.click();
    fixture.detectChanges();
    const form = root.querySelector<HTMLFormElement>('form[aria-label="Abandon collaboration item"]')!;
    const reason = form.querySelector('textarea')!;
    const submit = () => form.dispatchEvent(new Event('submit', { cancelable: true }));

    submit();
    http.expectNone((r) => r.method === 'POST');
    reason.value = '  Superseded by the new handoff  ';
    submit();
    const request = http.expectOne((r) => r.method === 'POST' && r.url.endsWith(abandon.link));
    expect(request.request.body).toEqual({ reason: 'Superseded by the new handoff' });
    request.flush(null, { status: 403, statusText: 'Forbidden' });
    fixture.detectChanges();
    expect(form.querySelector('[role="alert"]')).not.toBeNull();
    expect(reason.value).toContain('Superseded');

    submit();
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith(abandon.link)).flush(null);
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/pages/new')).flush(saved);
    fixture.detectChanges();
    expect(root.querySelector('form[aria-label="Abandon collaboration item"]')).toBeNull();
  });

  it('refuses to save while a role row is chosen but not added, and says so instead of silently ignoring it', () => {
    const { http, component, fixture } = setup();
    http.expectOne((r) => r.url.endsWith('/api/pages/new')).flush(blank);
    fixture.detectChanges();
    const host = component as unknown as { onSave(v: Record<string, string | null>): void; setPending(name: string, pending: boolean): void; saveErrors(): string[] };

    host.setPending('TenantRoles', true);
    host.onSave({ Title: 'Home' });

    http.expectNone((r) => r.method === 'POST' || r.method === 'PUT');
    expect(host.saveErrors().join(' ')).toContain('press Add');
    // visible beside the Save button, not only held in a signal: this was the silent failure
    fixture.detectChanges();
    const alert = (fixture.nativeElement as HTMLElement).querySelector('.admin-entity__error[role="alert"]');
    expect(alert?.textContent).toContain('press Add');

    host.setPending('TenantRoles', false);
    host.onSave({ Title: 'Home' });
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/pages')).flush(saved);
  });

  describe('the post editor and missing tags or categories', () => {
    function postEditor(): { http: HttpTestingController; component: AdminEntity } {
      TestBed.configureTestingModule({
        providers: [
          { provide: Router, useValue: { navigate: vi.fn().mockResolvedValue(true), getCurrentNavigation: () => null } },
          provideHttpClient(),
          provideHttpClientTesting(),
          { provide: ActivatedRoute, useValue: { snapshot: { data: { collection: '/api/posts', title: 'Posts' } }, paramMap: new BehaviorSubject(convertToParamMap({ id: 'new' })).asObservable() } },
        ],
      });
      const fixture = TestBed.createComponent(AdminEntity);
      fixture.detectChanges();
      return { http: TestBed.inject(HttpTestingController), component: fixture.componentInstance };
    }

    const adders = (c: AdminEntity) => (c as unknown as { adders(): Record<string, string> }).adders();

    it('lets a person who holds the add right add tags and categories from the post form', () => {
      const { http, component } = postEditor();
      http.expectOne((r) => r.url.endsWith('/api/posts/new')).flush(blank);
      http.expectOne((r) => r.url.endsWith('/api/auth/rights')).flush({ userName: 'x', rights: [{ name: 'taxonomy.add', description: '' }] });

      expect(adders(component)).toEqual({ Tags: '/api/tags', Categories: '/api/categories' });
    });

    it('offers no add boxes to a person who holds neither right', () => {
      const { http, component } = postEditor();
      http.expectOne((r) => r.url.endsWith('/api/posts/new')).flush(blank);
      http.expectOne((r) => r.url.endsWith('/api/auth/rights')).flush({ userName: 'x', rights: [{ name: 'posts.create', description: '' }] });

      expect(adders(component)).toEqual({});
    });

    it('does not ask for rights on a collection that has no tags', () => {
      const { http } = setup();
      http.expectOne((r) => r.url.endsWith('/api/pages/new')).flush(blank);

      http.expectNone((r) => r.url.endsWith('/api/auth/rights'));
    });
  });

  describe('the collaboration editor and missing tags', () => {
    function editor(collection: string, rights: string[] | null) {
      TestBed.configureTestingModule({
        providers: [
          { provide: Router, useValue: { navigate: vi.fn().mockResolvedValue(true), getCurrentNavigation: () => null } },
          provideHttpClient(),
          provideHttpClientTesting(),
          { provide: ActivatedRoute, useValue: { snapshot: { data: { collection, title: 'x' } }, paramMap: new BehaviorSubject(convertToParamMap({ id: 'new' })).asObservable() } },
        ],
      });
      const fixture = TestBed.createComponent(AdminEntity);
      fixture.detectChanges();
      const http = TestBed.inject(HttpTestingController);
      http.expectOne((r) => r.url.endsWith(`${collection}/new`)).flush(blank);
      if (rights) {
        http.expectOne((r) => r.url.endsWith('/api/auth/rights')).flush({ userName: 'x', rights: rights.map((name) => ({ name, description: '' })) });
      }
      return { http, fixture, component: fixture.componentInstance as unknown as { adders(): Record<string, string>; onSave(v: Record<string, string | null>): void } };
    }

    it('lets a person who may write collaboration add a collaboration tag from the item', () => {
      expect(editor('/api/collaboration', ['collaboration.write']).component.adders()).toEqual({ Tags: '/api/collaboration-tags' });
    });

    it('does not offer it for the blog tag right, which is about another list', () => {
      expect(editor('/api/collaboration', ['taxonomy.add']).component.adders()).toEqual({});
    });

    it('stays on a blank form after adding a tag on the collaboration Tags screen', () => {
      const { http, component } = editor('/api/collaboration-tags', null);
      component.onSave({ Name: 'Beta' });
      http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/collaboration-tags')).flush(saved);

      http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/collaboration-tags/new')).flush(blank);
    });
  });

  describe('adding several tags in a row', () => {
    function tagEditor(): { http: HttpTestingController; component: AdminEntity; navigate: ReturnType<typeof vi.fn>; fixture: ReturnType<typeof TestBed.createComponent<AdminEntity>> } {
      const navigate = vi.fn().mockResolvedValue(true);
      TestBed.configureTestingModule({
        providers: [
          { provide: Router, useValue: { navigate, getCurrentNavigation: () => null } },
          provideHttpClient(),
          provideHttpClientTesting(),
          { provide: ActivatedRoute, useValue: { snapshot: { data: { collection: '/api/tags', title: 'Tags' } }, paramMap: new BehaviorSubject(convertToParamMap({ id: 'new' })).asObservable() } },
        ],
      });
      const fixture = TestBed.createComponent(AdminEntity);
      fixture.detectChanges();
      return { http: TestBed.inject(HttpTestingController), component: fixture.componentInstance, navigate, fixture };
    }

    it('after a new tag is saved, stays on a blank new-tag form and says what was added, so the next tag can be typed at once', () => {
      const { http, component, navigate, fixture } = tagEditor();
      http.expectOne((r) => r.url.endsWith('/api/tags/new')).flush(blank);
      (component as unknown as { onSave(v: Record<string, string | null>): void }).onSave({ Title: 'Signals' });
      http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/tags')).flush(saved);

      http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/tags/new')).flush(blank);
      fixture.detectChanges();

      expect(navigate).not.toHaveBeenCalled();
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('Added “Signals”');
    });
  });
});
