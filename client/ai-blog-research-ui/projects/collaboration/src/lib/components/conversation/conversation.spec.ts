// Assessed 2026-10-24 17:37 CT (Claude): automated scan for secrets, injection and unsafe patterns - no finding in this file. See docs/artifacts/Claude-2026-10-24-security-practices-patterns-review.md (ai-research-blog).
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideMarkdown } from 'ngx-markdown';
import { Conversation } from './conversation';

describe('Conversation', () => {
  function setup() {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideMarkdown()] });
    const fixture = TestBed.createComponent(Conversation);
    fixture.componentRef.setInput('postId', 'p1');
    fixture.detectChanges();
    return { fixture, http: TestBed.inject(HttpTestingController), root: fixture.nativeElement as HTMLElement };
  }

  it('shows the thread oldest first with decisions marked, and says so when it is empty', async () => {
    const { fixture, http, root } = setup();
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/posts/p1/comments')).flush([
      { id: 'c1', author: 'Claude', kind: 'Comment', created: '2026-10-23T10:00:00Z', body: 'Question one' },
      { id: 'c2', author: 'Admin', kind: 'Decision', created: '2026-10-23T11:00:00Z', body: 'Go ahead' },
    ]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const entries = Array.from(root.querySelectorAll('article')) as HTMLElement[];
    expect(entries.map((e) => e.querySelector('strong')?.textContent)).toEqual(['Claude', 'Admin']);
    expect(entries[0].querySelector('.conversation__decision')).toBeNull();
    expect(entries[1].querySelector('.conversation__decision')?.textContent?.trim()).toBe('Decision');
    expect(root.querySelector('.conversation__none')).toBeNull();
  });

  it('adds an entry, appends what the server returns and clears the box', async () => {
    const { fixture, http, root } = setup();
    http.expectOne((r) => r.method === 'GET').flush([]);
    fixture.detectChanges();
    expect(root.querySelector('.conversation__none')).not.toBeNull();

    const component = fixture.componentInstance as unknown as { text: string; send(): void };
    component.text = '  Approved, go ahead  ';
    component.send();

    const post = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/posts/p1/comments'));
    expect(post.request.body).toEqual({ text: 'Approved, go ahead', kind: 'Comment' });
    post.flush({ id: 'c3', author: 'Admin', kind: 'Comment', created: '2026-10-23T12:00:00Z', body: 'Approved, go ahead' });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(root.querySelectorAll('article').length).toBe(1);
    expect(component.text).toBe('');
  });

  it('does not send an empty text, and shows the server refusal', () => {
    const { fixture, http, root } = setup();
    http.expectOne((r) => r.method === 'GET').flush([]);
    const component = fixture.componentInstance as unknown as { text: string; send(): void };

    component.text = '   ';
    component.send();
    http.expectNone((r) => r.method === 'POST');

    component.text = 'hello';
    component.send();
    http.expectOne((r) => r.method === 'POST').flush({ title: 'no' }, { status: 403, statusText: 'Forbidden' });
    fixture.detectChanges();

    expect(root.querySelector('[role="alert"]')?.textContent).toContain('permission');
  });
});

describe('Conversation quick replies', () => {
  beforeEach(() => globalThis.localStorage?.removeItem('adv.reply-draft.posts.p1'));

  const actions = [
    { name: 'approve', label: 'Approve', link: '/api/posts/p1/approve' },
    { name: 'request-changes', label: 'Request changes', link: '/api/posts/p1/request-changes' },
  ];

  function setup(withActions = true, base: 'posts' | 'collaboration' = 'posts') {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideMarkdown()] });
    const fixture = TestBed.createComponent(Conversation);
    fixture.componentRef.setInput('postId', 'p1');
    fixture.componentRef.setInput('base', base);
    fixture.componentRef.setInput('actions', withActions ? actions : []);
    const changed = vi.fn();
    fixture.componentInstance.changed.subscribe(changed);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith(`/api/${base}/p1/comments`)).flush([]);
    fixture.detectChanges();
    return { fixture, http, changed, root: fixture.nativeElement as HTMLElement, component: fixture.componentInstance as unknown as { approve(): void; changeRequest(): void; ask(): void; backlog(): void; addComment(): void; send(): void; text: string } };
  }

  it('on a post offers Approve and Change request only while the server offered them, and always Add comment (no Ask, no Backlog)', () => {
    const withActions = setup().root;
    const labels = Array.from(withActions.querySelectorAll('.conversation__quick > button')).map((b) => b.textContent?.trim());
    expect(labels).toEqual(['thumb_up Approve', 'rate_review Change request', 'add_comment Add comment']);

    TestBed.resetTestingModule();
    const without = setup(false).root;
    expect(Array.from(without.querySelectorAll('.conversation__quick > button')).map((b) => b.textContent?.trim())).toEqual(['add_comment Add comment']);
  });

  describe('reply type on a collaboration item (human, 2026-12-17: one drop-down instead of buttons and a checkbox)', () => {
    const options = (root: HTMLElement) => Array.from(root.querySelectorAll('select[name="replyKind"] option')).map((o) => o.textContent?.trim());
    function choose(root: HTMLElement, fixture: { detectChanges(): void }, value: string): void {
      const select = root.querySelector('select[name="replyKind"]') as HTMLSelectElement;
      select.value = value;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    }

    it('offers every type in one drop-down, starting on Comment, with no quick buttons and no checkbox; a post has no drop-down', () => {
      const { root } = setup(true, 'collaboration');
      expect(options(root)).toEqual(['Comment', 'Question', 'Approve', 'Change request', 'Backlog', 'Decision']);
      expect(root.querySelectorAll('.conversation__quick > button').length).toBe(0);
      expect(root.querySelector('mat-checkbox')).toBeNull();

      TestBed.resetTestingModule();
      expect(setup(true, 'posts').root.querySelector('select[name="replyKind"]')).toBeNull();
    });

    it('leaves out Approve and Change request when the server does not offer them', () => {
      expect(options(setup(false, 'collaboration').root)).toEqual(['Comment', 'Question', 'Backlog', 'Decision']);
    });

    it.each(['Comment', 'Question', 'Backlog', 'Decision'])('sends %s as that type and runs no review action', (kind) => {
      const { root, fixture, http, component, changed } = setup(true, 'collaboration');
      choose(root, fixture, kind);
      component.text = 'words';
      component.send();

      http.expectNone((r) => r.url.endsWith('/approve') || r.url.endsWith('/request-changes'));
      const post = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/collaboration/p1/comments'));
      expect(post.request.body).toEqual({ text: 'words', kind });
      post.flush({ id: 'c1', author: 'Admin', kind, created: '2026-12-17T10:00:00Z', body: 'words' });
      expect(changed).not.toHaveBeenCalled();
    });

    it.each([
      ['Approval', '/approve'],
      ['ChangeRequest', '/request-changes'],
    ])('%s does nothing until Send, then runs the review action and posts the note with that type', (kind, route) => {
      const { root, fixture, http, component, changed } = setup(true, 'collaboration');
      choose(root, fixture, kind);
      http.expectNone((r) => r.method === 'POST');
      component.text = 'my note';
      component.send();

      http.expectOne((r) => r.method === 'POST' && r.url.endsWith(route)).flush(null);
      const post = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/comments'));
      expect(post.request.body).toEqual({ text: 'my note', kind });
      post.flush({ id: 'c1', author: 'Admin', kind, created: '2026-12-17T10:00:00Z', body: 'my note' });
      expect(changed).toHaveBeenCalledTimes(1);
    });

    it('approves without a note: the reply then says Approved.', () => {
      const { root, fixture, http, component } = setup(true, 'collaboration');
      choose(root, fixture, 'Approval');
      component.send();

      http.expectOne((r) => r.url.endsWith('/approve')).flush(null);
      expect(http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/comments')).request.body).toEqual({ text: 'Approved.', kind: 'Approval' });
    });

    it('never sends an approval as something else when the server no longer offers it', () => {
      const { root, fixture, http, component } = setup(true, 'collaboration');
      choose(root, fixture, 'Approval');
      fixture.componentRef.setInput('actions', []);
      fixture.detectChanges();
      component.text = 'ok';
      component.send();

      http.expectNone((r) => r.method === 'POST');
    });
  });

  describe('editing a reply', () => {
    function withEntries() {
      const made = setup(true, 'collaboration');
      (made.fixture.componentInstance as unknown as { entries: { set(v: unknown[]): void } }).entries.set([
        { id: 'mine', author: 'Admin', kind: 'Comment', created: '2026-12-16T10:00:00Z', body: 'teh plan', canEdit: true },
        { id: 'theirs', author: 'Copilot', kind: 'Question', created: '2026-12-16T11:00:00Z', body: 'why?', canEdit: false },
        { id: 'approved', author: 'Admin', kind: 'Approval', created: '2026-12-16T12:00:00Z', body: 'goood', canEdit: true, edited: '2026-12-16T13:00:00Z' },
      ]);
      made.fixture.detectChanges();
      const articles = () => Array.from(made.root.querySelectorAll('article')) as HTMLElement[];
      const press = (article: number, label: string) => {
        (articles()[article].querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement).click();
        made.fixture.detectChanges();
      };
      const c = made.fixture.componentInstance as unknown as { editText: string; editKind: string };
      return { ...made, articles, press, c };
    }

    it('offers the pencil only on replies the server says are mine, names the type and marks an edited one', () => {
      const { articles } = withEntries();

      expect(articles().map((a) => a.querySelector('button[aria-label="Edit"]') !== null)).toEqual([true, false, true]);
      expect(articles()[1].querySelector('.conversation__kind')?.textContent?.trim()).toBe('Question');
      expect(articles()[2].querySelector('.conversation__kind')?.textContent?.trim()).toBe('Approve');
      expect(articles()[2].textContent).toContain('edited');
      expect(articles()[0].textContent).not.toContain('edited');
    });

    it('saves the corrected text and type, and runs no review action', () => {
      const { http, press, c, fixture, articles, changed } = withEntries();
      press(0, 'Edit');
      expect(c.editText).toBe('teh plan');
      c.editText = 'the plan?';
      c.editKind = 'Question';
      press(0, 'Save');

      http.expectNone((r) => r.url.endsWith('/approve') || r.url.endsWith('/request-changes'));
      const put = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/api/collaboration/p1/comments/mine'));
      expect(put.request.body).toEqual({ text: 'the plan?', kind: 'Question' });
      put.flush({ id: 'mine', author: 'Admin', kind: 'Question', created: '2026-12-16T10:00:00Z', body: 'the plan?', canEdit: true, edited: '2026-12-17T10:00:00Z' });
      fixture.detectChanges();

      expect(articles()[0].querySelector('textarea')).toBeNull();
      expect(articles()[0].querySelector('.conversation__kind')?.textContent?.trim()).toBe('Question');
      expect(articles().length).toBe(3);
      expect(changed).not.toHaveBeenCalled();
    });

    it('Cancel changes nothing', () => {
      const { http, press, c, articles } = withEntries();
      press(0, 'Edit');
      c.editText = 'something else';
      press(0, 'Cancel');

      http.expectNone((r) => r.method === 'PUT');
      expect(articles()[0].querySelector('textarea')).toBeNull();
    });

    it('lets an approval note have its text corrected, but not its type', () => {
      const { press, articles } = withEntries();
      press(2, 'Edit');

      expect(articles()[2].querySelector('textarea')).not.toBeNull();
      expect(articles()[2].querySelector('select')).toBeNull();
    });

    it('keeps the editor open with the text when the server refuses', () => {
      const { http, press, c, fixture, articles } = withEntries();
      press(0, 'Edit');
      c.editText = 'corrected';
      press(0, 'Save');
      http.expectOne((r) => r.method === 'PUT').flush({ title: 'no' }, { status: 403, statusText: 'Forbidden' });
      fixture.detectChanges();

      expect(articles()[0].querySelector('textarea')).not.toBeNull();
      expect(c.editText).toBe('corrected');
    });
  });

  it('Add comment on a post puts the cursor in the reply box and prefixes nothing', () => {
    const { component, root, fixture } = setup();

    component.addComment();
    fixture.detectChanges();

    expect(component.text).toBe('');
    expect(document.activeElement).toBe(root.querySelector('textarea[name="text"]'));
  });

  it('Add comment with text in the box posts that comment (it is the button that adds it) and does nothing else', () => {
    const { component, http, fixture } = setup();
    component.text = 'Looks good to me';

    component.addComment();

    const post = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/posts/p1/comments'));
    expect(post.request.body).toEqual({ text: 'Looks good to me', kind: 'Comment' });
    http.expectNone((r) => r.url.endsWith('/approve') || r.url.endsWith('/request-changes'));
    post.flush({ id: 'c9', author: 'Admin', kind: 'Comment', created: '2026-11-01T12:00:00Z', body: 'Looks good to me' });
    fixture.detectChanges();
    expect(component.text).toBe('');
  });

  it('on a post the send icon appears only while an Approve or Change request note is being written; on a collaboration item it is always there', () => {
    const post = setup();
    expect(post.root.querySelector('button[type="submit"]')).toBeNull();
    post.component.approve();
    post.fixture.detectChanges();
    expect(post.root.querySelector('button[type="submit"]')).not.toBeNull();

    TestBed.resetTestingModule();
    const item = setup(true, 'collaboration');
    expect(item.root.querySelector('button[type="submit"]')).not.toBeNull();
  });

  it('Backlog starts a plain reply that is only a comment: no review action is run', () => {
    const { http, changed, component } = setup();

    component.backlog();
    expect(component.text).toBe('Backlog: ');
    component.text = 'Backlog: show Backlog next to Ask';
    component.send();
    http.expectNone((r) => r.url.endsWith('/approve') || r.url.endsWith('/request-changes'));
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/posts/p1/comments')).flush({ id: 'c3', author: 'Admin', kind: 'Comment', created: '2026-10-25T15:05:00Z', body: 'x' });
    expect(changed).not.toHaveBeenCalled();
  });

  it('Approve starts a reply; nothing is approved until Send, and what was typed goes with the approval', () => {
    const { http, changed, component } = setup();

    component.text = 'All tests passed, looks excellent.';
    component.approve();
    http.expectNone((r) => r.url.endsWith('/approve'));
    expect(component.text).toBe('All tests passed, looks excellent.');

    component.send();
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/posts/p1/approve')).flush(null);
    const note = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/posts/p1/comments'));
    expect(note.request.body).toEqual({ text: 'All tests passed, looks excellent.', kind: 'Comment' });
    note.flush({ id: 'c1', author: 'Admin', kind: 'Comment', created: '2026-10-23T15:00:00Z', body: 'x' });

    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('Approve with an empty box starts the note with Approved: and Ask cancels the approval', () => {
    const { http, changed, component } = setup();

    component.approve();
    expect(component.text).toBe('Approved: ');
    component.ask();
    component.text = 'Question: which settings first?';
    component.send();
    http.expectNone((r) => r.url.endsWith('/approve'));
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/posts/p1/comments')).flush({ id: 'c2', author: 'Admin', kind: 'Comment', created: '2026-10-23T15:01:00Z', body: 'x' });

    expect(changed).not.toHaveBeenCalled();
  });
  it('Change request sends the reply together with the request for changes; Ask only starts a question', () => {
    const { http, changed, component } = setup();

    component.changeRequest();
    expect(component.text).toBe('Change request: ');
    component.text = 'Change request: split this into two posts';
    component.send();
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/posts/p1/request-changes')).flush(null);
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/posts/p1/comments')).flush({ id: 'c2', author: 'Admin', kind: 'Comment', created: '2026-10-23T15:05:00Z', body: 'x' });
    expect(changed).toHaveBeenCalledTimes(1);

    component.ask();
    expect(component.text).toBe('Question: ');
    component.text = 'Question: which settings first?';
    component.send();
    http.expectNone((r) => r.url.endsWith('/request-changes'));
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/posts/p1/comments')).flush({ id: 'c3', author: 'Admin', kind: 'Comment', created: '2026-10-23T15:10:00Z', body: 'x' });
    expect(changed).toHaveBeenCalledTimes(1);   // a plain question does not change the review state
  });
});

describe('Conversation reply box', () => {
  function setup() {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideMarkdown()] });
    const fixture = TestBed.createComponent(Conversation);
    fixture.componentRef.setInput('postId', 'p1');
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((r) => r.method === 'GET').flush([]);
    fixture.detectChanges();
    return { fixture, http, root: fixture.nativeElement as HTMLElement };
  }

  it('uploads a chosen image and inserts the Markdown that shows it at the cursor', async () => {
    const { fixture, http, root } = setup();
    const component = fixture.componentInstance as unknown as { text: string };
    component.text = 'Look:\nafter';
    fixture.detectChanges();
    await fixture.whenStable();
    const area = root.querySelector('textarea') as HTMLTextAreaElement;
    area.value = component.text;   // ngModel writes the box asynchronously; set it so the cursor position exists
    area.setSelectionRange(6, 6);
    const input = root.querySelector('input[type="file"]') as HTMLInputElement;

    Object.defineProperty(input, 'files', { value: [new File([new Uint8Array([0x89, 0x50])], 'shot.png', { type: 'image/png' })], configurable: true });
    input.dispatchEvent(new Event('change'));
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/media')).flush({ id: 'm1', name: 'shot.png', url: 'https://api.test/api/media/m1/shot.png', markdown: '![shot](https://api.test/api/media/m1/shot.png)' });

    expect(component.text).toBe('Look:\n![shot](https://api.test/api/media/m1/shot.png)\nafter');
  });

  it('shows a refused upload in the server own words and changes nothing', () => {
    const { fixture, http, root } = setup();
    const component = fixture.componentInstance as unknown as { text: string };
    component.text = 'keep';
    const input = root.querySelector('input[type="file"]') as HTMLInputElement;

    Object.defineProperty(input, 'files', { value: [new File(['<html>'], 'evil.png', { type: 'image/png' })], configurable: true });
    input.dispatchEvent(new Event('change'));
    http.expectOne((r) => r.url.endsWith('/api/media')).flush({ title: 'Only PNG, JPEG, GIF and WebP images are accepted.' }, { status: 400, statusText: 'Bad Request' });
    fixture.detectChanges();

    expect(root.querySelector('.conversation__error')?.textContent).toContain('Only PNG, JPEG, GIF and WebP');
    expect(component.text).toBe('keep');
  });

  it('previews the reply rendered, then goes back to the editor', async () => {
    const { fixture, root } = setup();
    const component = fixture.componentInstance as unknown as { text: string };
    component.text = '**bold** reply';
    const toggle = Array.from(root.querySelectorAll('.conversation__tools button')).find((b) => b.getAttribute('aria-label')?.startsWith('Preview')) as HTMLButtonElement;

    toggle.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(root.querySelector('.conversation__preview strong')?.textContent).toBe('bold');
    expect(root.querySelector('textarea')).toBeNull();
  });

  it('says changes are requested, hides the quick replies, and can take the request back', async () => {
    const { fixture, http, root } = setup();
    fixture.componentRef.setInput('actions', [{ name: 'withdraw-changes', label: 'Cancel change request', link: '/api/collaboration/p1/withdraw-changes' }]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(root.querySelector('.conversation__awaiting')?.textContent).toContain('Changes requested');
    expect(root.querySelector('.conversation__quick')?.textContent).not.toContain('Ask');
    expect(root.querySelector('.conversation__quick')?.textContent).not.toContain('Approve');

    const changed = vi.fn();
    fixture.componentInstance.changed.subscribe(changed);
    (Array.from(root.querySelectorAll('.conversation__awaiting button')).find((b) => b.textContent?.includes('Cancel change request')) as HTMLElement).click();
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/collaboration/p1/withdraw-changes')).flush(null);

    expect(changed).toHaveBeenCalled();
  });
});
describe('Conversation unsent reply', () => {
  const key = 'adv.reply-draft.posts.p1';

  const store = new Map<string, string>();
  const fake: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k) => store.get(k) ?? null,
    key: (i) => [...store.keys()][i] ?? null,
    removeItem: (k) => void store.delete(k),
    setItem: (k, v) => void store.set(k, String(v)),
  };

  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', fake);
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideMarkdown()] });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function open(postId = 'p1') {
    const fixture = TestBed.createComponent(Conversation);
    fixture.componentRef.setInput('postId', postId);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((r) => r.method === 'GET').flush([]);
    fixture.detectChanges();
    return { fixture, http, component: fixture.componentInstance as unknown as { text: string; send(): void } };
  }

  it('keeps what is typed in the browser and restores it when the item is opened again', () => {
    const first = open();
    first.component.text = 'half a thought';
    expect(localStorage.getItem(key)).toBe('half a thought');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideMarkdown()] });

    const again = open();

    expect(again.component.text).toBe('half a thought');
  });

  it('keeps a draft per item, so one item never shows the words meant for another', () => {
    open().component.text = 'for p1';
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideMarkdown()] });

    expect(open('p2').component.text).toBe('');
  });

  it('forgets the draft once the reply is sent, and when the box is emptied', () => {
    const { http, component, fixture } = open();
    component.text = 'sent soon';
    component.send();
    http.expectOne((r) => r.method === 'POST').flush({ id: 'c1', author: 'Admin', kind: 'Comment', created: '2026-11-19T10:00:00Z', body: 'sent soon' });
    fixture.detectChanges();

    expect(localStorage.getItem(key)).toBeNull();

    component.text = 'again';
    component.text = '';
    expect(localStorage.getItem(key)).toBeNull();
  });

  it('works when the browser refuses storage', () => {
    const blocked = vi.spyOn(fake, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(fake, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    const { component } = open();
    component.text = 'still works';

    expect(component.text).toBe('still works');
    blocked.mockRestore();
    vi.restoreAllMocks();
  });

  describe('reply box default (human, 2026-10-25)', () => {
    function openItem() {
      TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideMarkdown()] });
      const fixture = TestBed.createComponent(Conversation);
      fixture.componentRef.setInput('postId', 'i1');
      fixture.componentRef.setInput('base', 'collaboration');
      fixture.detectChanges();
      TestBed.inject(HttpTestingController).expectOne((r) => r.method === 'GET').flush([]);
      fixture.detectChanges();
      return { fixture, root: fixture.nativeElement as HTMLElement, component: fixture.componentInstance as unknown as { text: string } };
    }

    it('opens a collaboration item ready to type (human, 2026-12-17: no pencil to press first)', () => {
      const { root } = openItem();

      expect(root.querySelector('textarea[name="text"]')).not.toBeNull();
      expect(root.querySelector('.conversation__preview')).toBeNull();
    });

    it('keeps a post comment box as the editor', () => {
      TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideMarkdown()] });
      const fixture = TestBed.createComponent(Conversation);
      fixture.componentRef.setInput('postId', 'p1');
      fixture.detectChanges();

      expect((fixture.nativeElement as HTMLElement).querySelector('textarea')).not.toBeNull();
    });
  });
});
