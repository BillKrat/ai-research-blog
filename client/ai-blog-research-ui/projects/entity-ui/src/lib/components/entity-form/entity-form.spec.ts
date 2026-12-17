// Assessed 2026-10-24 17:37 CT (Claude): automated scan for secrets, injection and unsafe patterns - no finding in this file. See docs/artifacts/Claude-2026-10-24-security-practices-patterns-review.md (ai-research-blog).
import { provideMarkdown } from 'ngx-markdown';
import { TINYMCE_LOADER } from '../html-editor/html-editor';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SimpleChange } from '@angular/core';
import { EntityForm } from './entity-form';
import { EntityFormModel } from '@adventures/core';

function buildModel(): EntityFormModel {
  return {
    schema: {
      schemaIri: 'https://global-webnet.com/schema/User',
      fields: [
        { name: 'UserName', type: 'String', isRequired: true },
        { name: 'Email', type: 'String', isRequired: false },
      ],
    },
    entity: {
      entityId: 'user-1',
      values: { UserName: 'BillKrat', Email: 'bill@adventuresontheedge.net' },
    },
  };
}

/** Setting @Input()-bound properties directly (not through a host template) does not trigger
 * ngOnChanges on its own - this mirrors what Angular's own binding mechanism would do. */
function applyModel(fixture: ComponentFixture<EntityForm>, model: EntityFormModel): void {
  const previous = fixture.componentInstance.model;
  fixture.componentInstance.model = model;
  fixture.componentInstance.ngOnChanges({ model: new SimpleChange(previous, model, previous === undefined) });
}

describe('EntityForm', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [EntityForm] }).compileComponents();
  });

  it('renders one control per schema field, pre-filled from the entity values', () => {
    const fixture = TestBed.createComponent(EntityForm);
    applyModel(fixture, buildModel());
    fixture.detectChanges();

    const inputs = (fixture.nativeElement as HTMLElement).querySelectorAll('input');
    expect(inputs.length).toBe(2);
    expect(fixture.componentInstance.form.value).toEqual({
      UserName: 'BillKrat',
      Email: 'bill@adventuresontheedge.net',
    });
  });

  it('rebuilds the form when a new model is bound', () => {
    const fixture = TestBed.createComponent(EntityForm);
    applyModel(fixture, buildModel());
    fixture.detectChanges();

    applyModel(fixture, {
      schema: { schemaIri: 'x', fields: [{ name: 'DisplayName', type: 'String', isRequired: false }] },
      entity: { entityId: 'user-1', values: { DisplayName: 'Bill' } },
    });
    fixture.detectChanges();

    expect(Object.keys(fixture.componentInstance.form.controls)).toEqual(['DisplayName']);
  });

  it('emits the current form values on submit', () => {
    const fixture = TestBed.createComponent(EntityForm);
    applyModel(fixture, buildModel());
    fixture.detectChanges();

    let emitted: Record<string, string | null> | undefined;
    fixture.componentInstance.save.subscribe((values) => (emitted = values));

    fixture.componentInstance.form.controls['Email'].setValue('new@example.com');
    fixture.componentInstance.submit();

    expect(emitted).toEqual({ UserName: 'BillKrat', Email: 'new@example.com' });
  });

  function typedModel(): EntityFormModel {
    return {
      contractVersion: 1,
      permissions: { canUpdate: true, canDelete: false },
      schema: {
        schemaIri: 'x',
        fields: [
          { name: 'DOB', type: 'DATE', isRequired: false, label: 'Born', order: 20 },
          { name: 'Id', type: 'Guid', isRequired: false, label: 'Id', isReadOnly: true, order: 0 },
          { name: 'Active', type: 'Bool', isRequired: false, label: 'Is active', order: 30 },
          { name: 'Age', type: 'Int', isRequired: false, label: 'Age', order: 10 },
        ],
      },
      entity: { entityId: 'u1', values: { DOB: '1961-11-19', Id: 'u1', Active: 'true', Age: '64' } },
    };
  }

  it('uses the server label and order, and picks the control from the type', () => {
    const fixture = TestBed.createComponent(EntityForm);
    applyModel(fixture, typedModel());
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.fields.map((f) => f.name)).toEqual(['Id', 'Age', 'DOB', 'Active']);
    expect(root.querySelector('input[type="date"]')).not.toBeNull();
    expect(root.querySelector('input[type="number"]')).not.toBeNull();
    expect(root.querySelector('mat-checkbox')).not.toBeNull();
    expect(root.textContent).toContain('Born');
    expect(root.textContent).toContain('Is active');
  });

  it('disables a read-only field but still sends its value back unchanged, with booleans as true/false text', () => {
    const fixture = TestBed.createComponent(EntityForm);
    applyModel(fixture, typedModel());
    fixture.detectChanges();
    let emitted: Record<string, string | null> | undefined;
    fixture.componentInstance.save.subscribe((values) => (emitted = values));

    expect(fixture.componentInstance.form.controls['Id'].disabled).toBe(true);
    fixture.componentInstance.form.controls['Active'].setValue(false);
    fixture.componentInstance.submit();

    expect(emitted).toEqual({ DOB: '1961-11-19', Id: 'u1', Active: 'false', Age: '64' });
  });

  it('refuses a model of a newer contract version instead of guessing', () => {
    const fixture = TestBed.createComponent(EntityForm);
    applyModel(fixture, { ...typedModel(), contractVersion: 2 });
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('form')).toBeNull();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('older version');
  });

  function pageModel(): EntityFormModel {
    return {
      contractVersion: 1,
      schema: {
        schemaIri: 'urn:page',
        fields: [
          { name: 'Title', type: 'String', isRequired: true, label: 'Title', order: 1 },
          { name: 'Parent', type: 'ref:urn:page', isRequired: false, label: 'Parent', order: 2, refSchema: 'urn:page' },
          { name: 'Content', type: 'Markdown', isRequired: false, label: 'Content', order: 3 },
        ],
      },
      entity: { entityId: 'p1', values: { Title: 'Angular', Parent: 'p0', Content: '# Hello\n\nsome **bold** text' }, display: { Parent: 'Article' } },
      lookups: { Parent: '/api/lookups?schema=urn%3Apage&exclude=p1' },
    };
  }

  it('fills a pointer field select from the server lookup link and selects the current value', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const fixture = TestBed.createComponent(EntityForm);
    applyModel(fixture, pageModel());
    fixture.detectChanges();

    TestBed.inject(HttpTestingController)
      .expectOne((r) => r.url.includes('/api/lookups') && r.url.includes('exclude=p1'))
      .flush([{ id: 'p0', text: 'Article' }, { id: 'p2', text: 'Other' }]);
    fixture.detectChanges();
    const select = (fixture.nativeElement as HTMLElement).querySelector('select[aria-label="Parent"]') as HTMLSelectElement;

    expect(Array.from(select.options).map((o) => o.textContent?.trim())).toEqual(['None', 'Article', 'Other']);
    expect(select.value).toBe('p0');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Currently: Article');
  });

  it('opens a Markdown field in the Editor, with one switch to the Markdown text and no image buttons', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideMarkdown()] });
    const fixture = TestBed.createComponent(EntityForm);
    applyModel(fixture, pageModel());
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).expectOne((r) => r.url.includes('/api/lookups')).flush([]);
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const buttons = () => Array.from(root.querySelectorAll('.entity-form__rich-head button')).map((b) => b.getAttribute('aria-label'));

    expect(root.querySelector('adv-visual-editor')).not.toBeNull();
    expect(root.querySelector('textarea[aria-label="Content"]')).toBeNull();
    expect(buttons()).toEqual(['Markdown']);
    expect(root.querySelector('.entity-form__rich-head input[type="file"]')).toBeNull();
    expect(root.querySelector('.entity-form__image')).toBeNull();

    (root.querySelector('.entity-form__rich-head button') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(root.querySelector('textarea[aria-label="Content"]')).not.toBeNull();
    expect(buttons()).toEqual(['Preview']);
  });

  describe('document (HTML) editor', () => {
    function documentModel(format: string | null): EntityFormModel {
      const model = pageModel();
      const fields = [...model.schema.fields, { name: 'ContentFormat', type: 'String', isRequired: false, label: 'Format', isReadOnly: true, order: 9 }];
      // the Html editor holds HTML; a Markdown post holds Markdown (HTML inside Markdown keeps the Markdown view, tested below)
      const values: Record<string, string> = { ...model.entity.values, Content: format === 'Html' ? '<p>Hello <strong>there</strong></p>' : 'Hello **there**' };
      if (format !== null) {
        values['ContentFormat'] = format;
      }

      return { ...model, schema: { ...model.schema, fields }, entity: { ...model.entity, values } };
    }

    async function open(format: string | null) {
      const started: Record<string, unknown>[] = [];
      const editor = { content: '', handlers: [] as (() => void)[], on(_: string, h: () => void) { this.handlers.push(h); }, getContent() { return this.content; }, setContent(h: string) { this.content = h; }, remove() { /* nothing */ } };
      TestBed.configureTestingModule({
        providers: [
          provideHttpClient(),
          provideHttpClientTesting(),
          provideMarkdown(),
          {
            provide: TINYMCE_LOADER,
            useValue: () => Promise.resolve({ init: (config: Record<string, unknown>) => { started.push(config); editor.content = (config['target'] as HTMLTextAreaElement).value; (config['setup'] as (e: unknown) => void)(editor); return Promise.resolve([editor]); } }),
          },
        ],
      });
      const fixture = TestBed.createComponent(EntityForm);
      applyModel(fixture, documentModel(format));
      fixture.detectChanges();
      TestBed.inject(HttpTestingController).expectOne((r) => r.url.includes('/api/lookups')).flush([]);
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();
      return { fixture, root: fixture.nativeElement as HTMLElement, started, editor };
    }

    it('edits an Html post in the Word-like editor, with one HTML switch to its source', async () => {
      const { root, started } = await open('Html');

      expect(started.length).toBe(1);
      expect((started[0]['target'] as HTMLTextAreaElement).value).toBe('<p>Hello <strong>there</strong></p>');
      expect(root.querySelector('adv-html-editor')).not.toBeNull();
      expect(Array.from(root.querySelectorAll('.entity-form__rich-head button')).map((b) => b.getAttribute('aria-label'))).toEqual(['HTML']);
    });

    it('switches an Html post between the Word-like editor and its HTML source, keeping what was typed in either', async () => {
      const { fixture, root, started } = await open('Html');
      const click = async () => {
        (root.querySelector('.entity-form__rich-head button') as HTMLButtonElement).click();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
      };

      await click();
      const source = root.querySelector('textarea[data-field="Content"]') as HTMLTextAreaElement;
      expect(root.querySelector('adv-html-editor')).toBeNull();
      expect(source.value).toBe('<p>Hello <strong>there</strong></p>');
      expect(Array.from(root.querySelectorAll('.entity-form__rich-head button')).map((b) => b.getAttribute('aria-label'))).toEqual(['Editor']);
      expect(fixture.componentInstance.form.dirty).toBe(false);

      source.value = '<p>From the source</p>';
      source.dispatchEvent(new Event('input'));
      await click();

      expect(root.querySelector('adv-html-editor')).not.toBeNull();
      expect((started.at(-1)!['target'] as HTMLTextAreaElement).value).toBe('<p>From the source</p>');
      expect(fixture.componentInstance.form.value['Content']).toBe('<p>From the source</p>');
    });

    it('stores what is typed as HTML and marks the form changed, but not just because it opened', async () => {
      const { fixture, editor } = await open('Html');
      expect(fixture.componentInstance.form.dirty).toBe(false);
      expect(fixture.componentInstance.form.value['Content']).toBe('<p>Hello <strong>there</strong></p>');

      editor.content = '<p>Changed</p>';
      editor.handlers.forEach((h) => h());
      fixture.detectChanges();

      expect(fixture.componentInstance.form.value['Content']).toBe('<p>Changed</p>');
      expect(fixture.componentInstance.form.dirty).toBe(true);
    });


    it('opens a Markdown post, and a post with no format at all, in the Editor with the Markdown switch', async () => {
      for (const format of ['Markdown', null]) {
        TestBed.resetTestingModule();
        const { root } = await open(format);

        expect(root.querySelector('adv-html-editor')).toBeNull();
        expect(root.querySelector('adv-visual-editor')).not.toBeNull();
        expect(Array.from(root.querySelectorAll('.entity-form__rich-head button')).map((b) => b.getAttribute('aria-label'))).toEqual(['Markdown']);
      }
    });

    describe('a new post, where the format is a choice (human, 2026-12-10: developers write Markdown)', () => {
      const key = 'entity.last.urn:page.ContentFormat';

      function newPostModel(): EntityFormModel {
        const model = pageModel();
        const fields = [
          model.schema.fields[0],
          { name: 'ContentFormat', type: 'String', isRequired: false, label: 'Format', order: 2, choices: ['Html', 'Markdown'], remember: true },
          { ...model.schema.fields[2], order: 3 },
        ];
        return { contractVersion: 1, schema: { ...model.schema, fields }, entity: { entityId: '', values: { Title: '', ContentFormat: null as unknown as string, Content: '' } } };
      }

      async function openNew() {
        TestBed.configureTestingModule({
          providers: [
            provideHttpClient(),
            provideHttpClientTesting(),
            provideMarkdown(),
            { provide: TINYMCE_LOADER, useValue: () => Promise.resolve({ init: () => Promise.resolve([{ on() { /* nothing */ }, getContent: () => '', setContent() { /* nothing */ }, remove() { /* nothing */ } }]) }) },
          ],
        });
        const fixture = TestBed.createComponent(EntityForm);
        applyModel(fixture, newPostModel());
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        return { fixture, root: fixture.nativeElement as HTMLElement };
      }

      beforeEach(() => {
        const store = new Map<string, string>();
        vi.stubGlobal('localStorage', {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, value: string) => void store.set(k, value),
          removeItem: (k: string) => void store.delete(k),
          clear: () => store.clear(),
        });
      });

      afterEach(() => vi.unstubAllGlobals());

      it('starts in the Word-like editor, and choosing Markdown swaps in the Markdown editor before anything is typed', async () => {
        const { fixture, root } = await openNew();
        const select = root.querySelector('select[aria-label="Format"]') as HTMLSelectElement;
        expect(select.value).toBe('Html');
        expect(root.querySelector('adv-html-editor')).not.toBeNull();

        select.value = 'Markdown';
        select.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(root.querySelector('adv-html-editor')).toBeNull();
        expect(root.querySelector('adv-visual-editor')).not.toBeNull();
        expect(fixture.componentInstance.form.value['ContentFormat']).toBe('Markdown');
      });

      it('starts from the format last saved in this browser, so a developer who chose Markdown gets it again', async () => {
        localStorage.setItem(key, 'Markdown');
        const { root } = await openNew();

        expect((root.querySelector('select[aria-label="Format"]') as HTMLSelectElement).value).toBe('Markdown');
        expect(root.querySelector('adv-visual-editor')).not.toBeNull();
        expect(root.querySelector('adv-html-editor')).toBeNull();
      });
    });
  });

  describe('editor view of a Markdown field', () => {
    /** Types into the Markdown text box the way a person does, so the form and the screen both see it. */
    const type = (root: HTMLElement, text: string) => {
      const box = root.querySelector('textarea[aria-label="Content"]') as HTMLTextAreaElement;
      box.value = text;
      box.dispatchEvent(new Event('input'));
    };

    async function openPage(content?: string) {
      TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideMarkdown()] });
      const fixture = TestBed.createComponent(EntityForm);
      const model = pageModel();
      if (content !== undefined) {
        model.entity.values['Content'] = content;
      }

      applyModel(fixture, model);
      fixture.detectChanges();
      TestBed.inject(HttpTestingController).expectOne((r) => r.url.includes('/api/lookups')).flush([]);
      await fixture.whenStable();
      fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement;
      const click = async (label: string) => {
        (Array.from(root.querySelectorAll('.entity-form__rich-head button')).find((b) => b.getAttribute('aria-label') === label) as HTMLButtonElement).click();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
      };
      return { fixture, root, click };
    }

    it('shows the field formatted in the Editor from the start, and the switch goes Editor, Markdown, Preview, Editor', async () => {
      const { root, click } = await openPage();

      expect(root.querySelector('adv-visual-editor .ProseMirror h1')?.textContent).toBe('Hello');
      expect(root.querySelector('adv-visual-editor .ProseMirror strong')?.textContent).toBe('bold');
      expect(root.querySelector('textarea[aria-label="Content"]')).toBeNull();

      await click('Markdown');

      expect(root.querySelector('adv-visual-editor')).toBeNull();
      expect(root.querySelector('textarea[aria-label="Content"]')).not.toBeNull();

      await click('Preview');

      expect(root.querySelector('.entity-form__preview adv-markdown-content')).not.toBeNull();
      expect(root.querySelector('adv-visual-editor')).toBeNull();
      expect(root.querySelector('textarea[aria-label="Content"]')).toBeNull();
      expect(root.querySelector('.entity-form__rich-note')).toBeNull();

      await click('Editor');

      expect(root.querySelector('adv-visual-editor .ProseMirror h1')?.textContent).toBe('Hello');
    });

    it('does not change the stored text, or mark the form changed, just because the Editor was opened', async () => {
      const { fixture } = await openPage();

      expect(fixture.componentInstance.form.value['Content']).toBe('# Hello\n\nsome **bold** text');
      expect(fixture.componentInstance.form.dirty).toBe(false);
    });

    const html = '<table border="0"><tbody><tr><td><a href="/media/f.jpg">scan</a></td></tr></tbody></table>';

    it('opens text the Editor cannot keep in the Markdown view, says why, and leaves it exactly as stored', async () => {
      const { fixture, root } = await openPage(html);

      expect(root.querySelector('adv-visual-editor')).toBeNull();
      expect((root.querySelector('textarea[aria-label="Content"]') as HTMLTextAreaElement).value).toBe(html);
      expect(root.querySelector('.entity-form__rich-note')?.textContent).toContain('Preview');
      expect(fixture.componentInstance.form.dirty).toBe(false);
    });

    it('shows a read-only preview, not the Editor, while the text holds something it cannot keep, and the Editor once it is gone', async () => {
      const { fixture, root, click } = await openPage(html);

      await click('Preview');

      expect(root.querySelector('adv-visual-editor')).toBeNull();
      expect(root.querySelector('textarea[aria-label="Content"]')).toBeNull();
      expect(root.querySelector('.entity-form__preview adv-markdown-content')).not.toBeNull();
      expect(root.querySelector('.entity-form__rich-note')).not.toBeNull();
      expect(fixture.componentInstance.form.value['Content']).toBe(html);
      expect(fixture.componentInstance.form.dirty).toBe(false);

      await click('Markdown');
      expect(root.querySelector('textarea[aria-label="Content"]')).not.toBeNull();

      type(root, '# Plain now');
      fixture.detectChanges();
      await click('Preview');
      await click('Editor');

      expect(root.querySelector('adv-visual-editor')).not.toBeNull();
      expect(root.querySelector('.entity-form__rich-note')).toBeNull();
    });

    it('offers Preview, not the Editor, for HTML typed in the Markdown view', async () => {
      const { fixture, root, click } = await openPage();
      await click('Markdown');
      type(root, html);
      fixture.detectChanges();

      await click('Preview');

      expect(root.querySelector('adv-visual-editor')).toBeNull();
      expect(root.querySelector('.entity-form__rich-note')).not.toBeNull();
    });

    it('stores what is edited in the Editor as Markdown and marks the form changed', async () => {
      const { fixture } = await openPage();
      const editor = (fixture.debugElement.query((d) => d.name === 'adv-visual-editor').componentInstance as { editor: { commands: { selectAll(): boolean }; chain(): { focus(): { toggleBold(): { run(): boolean } } } } }).editor;

      editor.commands.selectAll();
      editor.chain().focus().toggleBold().run();
      fixture.detectChanges();

      expect(String(fixture.componentInstance.form.value['Content'])).toContain('**');
      expect(fixture.componentInstance.form.dirty).toBe(true);
    });
  });

  it('draws a multi-valued pointer as checkboxes over the lookup and posts the chosen ids as a comma-separated list', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const fixture = TestBed.createComponent(EntityForm);
    applyModel(fixture, {
      contractVersion: 1,
      schema: {
        schemaIri: 'urn:post',
        fields: [
          { name: 'Title', type: 'String', isRequired: true, label: 'Title', order: 1 },
          { name: 'Categories', type: 'refs:urn:category', isRequired: false, label: 'Categories', order: 2, refSchema: 'urn:category' },
        ],
      },
      entity: { entityId: 'p1', values: { Title: 'Post', Categories: 'c1' }, display: { Categories: 'Angular' } },
      lookups: { Categories: '/api/lookups?schema=urn%3Acategory' },
    });
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne((r) => r.url.includes('/api/lookups'))
      .flush([{ id: 'c1', text: 'Angular' }, { id: 'c2', text: 'CLI' }]);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const boxes = Array.from(root.querySelectorAll('.entity-form__choices input')) as HTMLInputElement[];
    let emitted: Record<string, string | null> | undefined;
    fixture.componentInstance.save.subscribe((values) => (emitted = values));

    expect(boxes.map((b) => b.checked)).toEqual([true, false]);
    boxes[1].click();
    fixture.componentInstance.submit();

    expect(emitted?.['Categories']).toBe('c1,c2');
  });

  describe('adding a missing tag or category while writing', () => {
    function postWithTags(): { fixture: ComponentFixture<EntityForm>; http: HttpTestingController; root: HTMLElement } {
      TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
      const fixture = TestBed.createComponent(EntityForm);
      applyModel(fixture, {
        contractVersion: 1,
        schema: {
          schemaIri: 'urn:post',
          fields: [
            { name: 'Title', type: 'String', isRequired: true, label: 'Title', order: 1 },
            { name: 'Tags', type: 'refs:urn:tag', isRequired: false, label: 'Tags', order: 2, refSchema: 'urn:tag' },
          ],
        },
        entity: { entityId: 'p1', values: { Title: 'Post', Tags: 't1' }, display: {} },
        lookups: { Tags: '/api/lookups?schema=urn%3Atag' },
      });
      fixture.componentRef.setInput('adders', { Tags: '/api/tags' });
      fixture.detectChanges();
      const http = TestBed.inject(HttpTestingController);
      http.expectOne((r) => r.url.includes('/api/lookups')).flush([{ id: 't1', text: 'Angular' }]);
      fixture.detectChanges();
      return { fixture, http, root: fixture.nativeElement as HTMLElement };
    }

    function type(root: HTMLElement, text: string): void {
      const box = root.querySelector('.entity-form__adder input') as HTMLInputElement;
      box.value = text;
      box.dispatchEvent(new Event('input'));
    }

    it('creates the new tag, offers it as a choice and ticks it, without leaving the form', () => {
      const { fixture, http, root } = postWithTags();
      let emitted: Record<string, string | null> | undefined;
      fixture.componentInstance.save.subscribe((values) => (emitted = values));

      type(root, '  Signals ');
      fixture.detectChanges();
      (root.querySelector('.entity-form__adder button') as HTMLButtonElement).click();
      const request = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/tags'));
      expect(request.request.body.values).toEqual({ Name: 'Signals' });
      request.flush({ schema: { schemaIri: 'urn:tag', fields: [] }, entity: { entityId: 't2', values: { Name: 'Signals' } } });
      fixture.detectChanges();

      const boxes = Array.from(root.querySelectorAll('.entity-form__choices input[type=checkbox]')) as HTMLInputElement[];
      expect(boxes.map((b) => b.checked)).toEqual([true, true]);
      expect((root.querySelector('.entity-form__adder input') as HTMLInputElement).value).toBe('');
      fixture.componentInstance.submit();
      expect(emitted?.['Tags']).toBe('t1,t2');
    });

    it('ticks an existing tag of the same name instead of creating a duplicate', () => {
      const { fixture, http, root } = postWithTags();

      type(root, 'angular');
      (root.querySelector('.entity-form__adder button') as HTMLButtonElement).click();
      fixture.detectChanges();

      http.expectNone((r) => r.method === 'POST');
      expect(fixture.componentInstance.form.value['Tags']).toBe('t1');
    });

    it('shows why the add failed and keeps the text', () => {
      const { fixture, http, root } = postWithTags();

      type(root, 'Forbidden');
      (root.querySelector('.entity-form__adder button') as HTMLButtonElement).click();
      http.expectOne((r) => r.method === 'POST').flush('no', { status: 403, statusText: 'Forbidden' });
      fixture.detectChanges();

      expect(root.querySelector('.entity-form__adder [role=alert]')).not.toBeNull();
      expect((root.querySelector('.entity-form__adder input') as HTMLInputElement).value).toBe('Forbidden');
    });

    it('offers no add box on a form that was given no adders', () => {
      TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
      const fixture = TestBed.createComponent(EntityForm);
      applyModel(fixture, {
        contractVersion: 1,
        schema: { schemaIri: 'urn:post', fields: [{ name: 'Tags', type: 'refs:urn:tag', isRequired: false, label: 'Tags', order: 1, refSchema: 'urn:tag' }] },
        entity: { entityId: 'p1', values: {}, display: {} },
        lookups: { Tags: '/api/lookups?schema=urn%3Atag' },
      });
      fixture.detectChanges();

      expect((fixture.nativeElement as HTMLElement).querySelector('.entity-form__adder')).toBeNull();
    });
  });

  describe('choices and remembered defaults', () => {
    const iri = 'https://schema.global-webnet.com/collaboration/CollaborationItem';

    function itemModel(entityId: string, values: Record<string, string> = {}): EntityFormModel {
      return {
        schema: {
          schemaIri: iri,
          fields: [
            { name: 'Kind', type: 'String', isRequired: false, choices: ['Developer', 'Research'], remember: true },
            { name: 'Branch', type: 'String', isRequired: false, remember: true },
          ],
        },
        entity: { entityId, values },
      };
    }

    beforeEach(() => {
      const store = new Map<string, string>();
      vi.stubGlobal('localStorage', {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key),
        clear: () => store.clear(),
      });
    });

    afterEach(() => vi.unstubAllGlobals());

    it('draws a dropdown for a field with choices and starts a new entity on the first choice', () => {
      const fixture = TestBed.createComponent(EntityForm);
      applyModel(fixture, itemModel(''));
      fixture.detectChanges();

      expect((fixture.nativeElement as HTMLElement).querySelectorAll('select option').length).toBe(2);
      expect(fixture.componentInstance.form.value['Kind']).toBe('Developer');
    });

    it('starts a new entity from the values last saved, and remembers a save', () => {
      localStorage.setItem(`entity.last.${iri}.Kind`, 'Research');
      localStorage.setItem(`entity.last.${iri}.Branch`, 'claude-x');
      const fixture = TestBed.createComponent(EntityForm);
      applyModel(fixture, itemModel(''));
      fixture.detectChanges();

      expect(fixture.componentInstance.form.value).toEqual({ Kind: 'Research', Branch: 'claude-x' });

      fixture.componentInstance.form.controls['Branch'].setValue('claude-y');
      fixture.componentInstance.submit();

      expect(localStorage.getItem(`entity.last.${iri}.Branch`)).toBe('claude-y');
    });

    it('lists a choice that is switched off but cannot be picked, and never starts on it', () => {
      localStorage.setItem(`entity.last.${iri}.Kind`, 'Research');
      const model = itemModel('');
      model.schema.fields[0].disabledChoices = ['Research'];
      const fixture = TestBed.createComponent(EntityForm);
      applyModel(fixture, model);
      fixture.detectChanges();

      const options = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('select option')) as HTMLOptionElement[];
      expect(options.find((o) => o.value === 'Research')?.disabled).toBe(true);
      expect(options.find((o) => o.value === 'Developer')?.disabled).toBe(false);
      expect(fixture.componentInstance.form.value['Kind']).toBe('Developer');
    });

    it('leaves an existing entity alone and does not overwrite the remembered values from it', () => {
      localStorage.setItem(`entity.last.${iri}.Branch`, 'claude-x');
      const fixture = TestBed.createComponent(EntityForm);
      applyModel(fixture, itemModel('item-1', { Kind: 'Research', Branch: '' }));
      fixture.detectChanges();
      fixture.componentInstance.submit();

      expect(fixture.componentInstance.form.value['Branch']).toBe('');
      expect(localStorage.getItem(`entity.last.${iri}.Branch`)).toBe('claude-x');
    });
  });
});

describe('EntityForm copy button for the id', () => {
  const id = '3f2b6c1e-0000-4000-8000-000000000001';
  const withId = (entityId: string, value: string): EntityFormModel => ({
    schema: {
      schemaIri: 'x',
      fields: [
        { name: 'Id', type: 'Guid', isRequired: false },
        { name: 'Title', type: 'String', isRequired: true },
      ],
    },
    entity: { entityId, values: { Id: value, Title: 'A' } },
  });

  function render(model: EntityFormModel) {
    TestBed.configureTestingModule({ imports: [EntityForm] });
    const fixture = TestBed.createComponent(EntityForm);
    applyModel(fixture, model);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('copies the id to the clipboard and says so', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { userAgent: '', clipboard: { writeText } });
    const { fixture, el } = render(withId(id, id));

    el.querySelector<HTMLButtonElement>('button[aria-label="Copy"]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(writeText).toHaveBeenCalledWith(id);
    expect(el.querySelector('button[aria-label="Copied"]')).not.toBeNull();
    vi.unstubAllGlobals();
  });

  it('copies the entity id when the Id field itself is empty', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { userAgent: '', clipboard: { writeText } });
    const { el } = render(withId(id, ''));

    el.querySelector<HTMLButtonElement>('button[aria-label="Copy"]')!.click();

    expect(writeText).toHaveBeenCalledWith(id);
    vi.unstubAllGlobals();
  });

  it('is not a submit button, and is not offered on a new item', () => {
    expect(render(withId(id, id)).el.querySelector('button[aria-label="Copy"]')!.getAttribute('type')).toBe('button');
    TestBed.resetTestingModule();
    expect(render(withId('', '')).el.querySelector('button[aria-label="Copy"]')).toBeNull();
  });
});
