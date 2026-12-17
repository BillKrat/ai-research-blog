// Assessed 2026-10-24 17:37 CT (Claude): automated scan for secrets, injection and unsafe patterns - no finding in this file. See docs/artifacts/Claude-2026-10-24-security-practices-patterns-review.md (ai-research-blog).
import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, inject, signal } from '@angular/core';
import { ReactiveFormsModule, UntypedFormControl, UntypedFormGroup } from '@angular/forms';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { Busy } from '../busy/busy';
import { VisualEditor } from '../visual-editor/visual-editor';
import { MarkdownContent } from '../markdown-content/markdown-content';
import { visualEditorKeeps } from '../visual-editor/visual-keeps';
import { HtmlEditor } from '../html-editor/html-editor';
import { EntityApiService, EntityFieldSchema, EntityFormModel, LookupOption, SUPPORTED_CONTRACT_VERSION, describeApiError } from '@adventures/core';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { LabelPipe } from '../../i18n/labels';

/** What a rich text field shows. */
export type RichView = 'editor' | 'source' | 'preview';

/** How a field is drawn; decided from the server-supplied type name, never from the entity. */
export type ControlKind = 'text' | 'date' | 'number' | 'checkbox' | 'ref' | 'refs' | 'markdown' | 'html' | 'choice';

/**
 * Renders one control per schema field, from the matching entity value. Generic: works for any EntityFormModel - a page hosts
 * it and projects its own Save/Delete/etc. actions via content projection. Everything about a field comes from the server: its
 * label, its place (order), whether it is read-only, and its type, which picks the control (a date picker for dates, a checkbox
 * for booleans, a number input for numbers, a select filled from the server lookup link for a pointer to another entity, a
 * text area with a preview for Markdown and HTML, text otherwise). A model of a newer contract version than this client knows is
 * refused, not guessed at. isRequired is a visual hint (the required marker); the server validates.
 */
@Component({
  selector: 'adv-entity-form',
  imports: [Busy, ReactiveFormsModule, MatFormFieldModule, MatInputModule, MatButtonModule, MatCheckboxModule, VisualEditor, HtmlEditor, MarkdownContent, MatIconModule, MatTooltipModule, LabelPipe],
  templateUrl: './entity-form.html',
  styleUrl: './entity-form.scss',
})
export class EntityForm implements OnChanges {
  private readonly api = inject(EntityApiService);

  @Input({ required: true }) model!: EntityFormModel;

  @Output() save = new EventEmitter<Record<string, string | null>>();

  readonly form = new UntypedFormGroup({});

  /** Choices of the pointer fields, by field name, as the server lookups answered. */
  protected readonly options = signal<Record<string, LookupOption[]>>({});

  /** True when the server speaks a newer contract than this client understands. */
  get unsupported(): boolean {
    return (this.model?.contractVersion ?? SUPPORTED_CONTRACT_VERSION) > SUPPORTED_CONTRACT_VERSION;
  }

  /** The fields in the server's order (sorted here too, so a server that forgets to still renders sensibly). */
  get fields(): EntityFieldSchema[] {
    return [...this.model.schema.fields].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['model']) {
      this.rebuildForm();
      this.loadOptions();
      this.idCopied.set(false);
    }
  }

  /** A Markdown-typed field whose sibling format field (Content and ContentFormat) says Html is a document written in the Word-like editor. */
  private isDocument(field: EntityFieldSchema): boolean {
    const format = this.form.controls[`${field.name}Format`]?.value ?? this.model?.entity.values[`${field.name}Format`];
    return format === 'Html';
  }

  kindOf(field: EntityFieldSchema): ControlKind {
    if (field.choices && field.choices.length > 0) {
      return 'choice';
    }

    if (field.refSchema) {
      return field.type.toLowerCase().startsWith('refs:') ? 'refs' : 'ref';
    }

    switch (field.type.toLowerCase()) {
      case 'date':
        return 'date';
      case 'bool':
      case 'boolean':
        return 'checkbox';
      case 'int':
      case 'integer':
      case 'long':
      case 'double':
      case 'decimal':
        return 'number';
      case 'markdown':
        return this.isDocument(field) ? 'html' : 'markdown';
      case 'html':
        return 'html';
      default:
        return 'text';
    }
  }

  protected readonly idCopied = signal(false);

  /** The id a saved entry can be copied by (to paste into a conversation or a session with an AI); null for any other field and for a new entry. */
  protected copyableId(field: EntityFieldSchema): string | null {
    if (field.name !== 'Id' || field.type.toLowerCase() !== 'guid' || !this.model.entity.entityId) {
      return null;
    }

    return this.model.entity.values[field.name] || this.model.entity.entityId;
  }

  protected async copyId(id: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(id);
      this.idCopied.set(true);
    } catch {
      this.idCopied.set(false);
    }
  }

  /** A choice the server lists but does not allow now (its plug-in is switched off). */
  protected isDisabledChoice(field: EntityFieldSchema, choice: string): boolean {
    return field.disabledChoices?.includes(choice) === true;
  }

  labelOf(field: EntityFieldSchema): string {
    return field.label?.trim() ? field.label : field.name;
  }

  /** A multi-valued pointer field holds a comma-separated list of ids; the checkboxes add and remove ids from it. */
  protected chosen(name: string): string[] {
    return String(this.form.controls[name]?.value ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter((id) => id.length > 0);
  }

  protected isChosen(name: string, id: string): boolean {
    return this.chosen(name).includes(id);
  }

  /**
   * Where a missing choice of a multi-valued pointer field may be created, by field name (the create link of the other collection, for example
   * Tags to /api/tags). The host sets it only when the person holds the right, so the add box never appears for someone who would be refused.
   */
  @Input() adders: Record<string, string> = {};

  /** What was typed in each add box, and why the last add failed. */
  protected readonly adding = signal<Record<string, string>>({});
  protected readonly addErrors = signal<Record<string, string>>({});

  protected typeNew(name: string, text: string): void {
    this.adding.update((current) => ({ ...current, [name]: text }));
  }

  /**
   * Adds what was typed as a new choice and ticks it, so the writer never leaves the post. A name that already exists (any case) is only ticked, never
   * created twice. A failed create keeps the text and says why.
   */
  protected addChoice(field: EntityFieldSchema): void {
    const name = field.name;
    const text = (this.adding()[name] ?? '').trim();
    const link = this.adders[name];
    if (!text || !link) {
      return;
    }

    this.addErrors.update((current) => ({ ...current, [name]: '' }));
    const existing = (this.options()[name] ?? []).find((option) => option.text.toLowerCase() === text.toLowerCase());
    if (existing) {
      if (!this.isChosen(name, existing.id)) {
        this.toggleChoice(name, existing.id);
      }

      this.typeNew(name, '');
      return;
    }

    this.api.create(link, { Name: text }).subscribe({
      next: (created) => {
        const id = created.entity.entityId;
        if (!id) {
          return;
        }

        this.options.update((current) => ({ ...current, [name]: [...(current[name] ?? []), { id, text }] }));
        this.toggleChoice(name, id);
        this.typeNew(name, '');
      },
      error: (error) => this.addErrors.update((current) => ({ ...current, [name]: describeApiError(error, `Could not add ${text}.`).join(' ') })),
    });
  }

  protected toggleChoice(name: string, id: string): void {
    const ids = this.chosen(name);
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    this.form.controls[name].setValue(next.join(','));
    this.form.controls[name].markAsDirty();
  }

  /**
   * What each rich field shows: the visual editor (what most people expect), the source text in the format the item has (Markdown or HTML; the format
   * itself never changes), or, for Markdown, a read-only preview as the site renders it (diagrams included).
   */
  protected readonly views = signal<Record<string, RichView>>({});

  protected viewOf(field: EntityFieldSchema): RichView {
    return this.views()[field.name] ?? 'editor';
  }

  /** False for Markdown the visual editor cannot hold without losing something. HTML items have their own editor, so they are always kept. */
  protected keeps(field: EntityFieldSchema): boolean {
    return this.kindOf(field) !== 'markdown' || visualEditorKeeps(this.textOf(field));
  }

  /**
   * Where the switch leads. HTML toggles between its editor and its source. Markdown goes Editor, Markdown, Preview and round again, leaving
   * out the Editor while the text holds something it cannot keep.
   */
  private nextView(field: EntityFieldSchema): RichView {
    const view = this.viewOf(field);
    if (view === 'editor') {
      return 'source';
    }

    if (view === 'source') {
      return this.kindOf(field) === 'markdown' ? 'preview' : 'editor';
    }

    return this.keeps(field) ? 'editor' : 'source';
  }

  /** The words on the switch: what it leads to, the source being named by its format. */
  protected switchKey(field: EntityFieldSchema): 'markdownMode' | 'htmlMode' | 'editorMode' | 'previewMode' {
    switch (this.nextView(field)) {
      case 'source':
        return this.kindOf(field) === 'html' ? 'htmlMode' : 'markdownMode';
      case 'preview':
        return 'previewMode';
      default:
        return 'editorMode';
    }
  }

  protected switchIcon(field: EntityFieldSchema): string {
    const next = this.nextView(field);
    return next === 'source' ? 'code' : next === 'preview' ? 'visibility' : 'edit_note';
  }

  protected switchView(field: EntityFieldSchema): void {
    const next = this.nextView(field);
    this.views.update((current) => ({ ...current, [field.name]: next }));
  }

  /** The Editor writes the whole text again on the first change, so text it cannot keep opens as Markdown instead. */
  private protectMarkdown(): void {
    const views: Record<string, RichView> = {};
    for (const field of this.model.schema.fields) {
      if (this.kindOf(field) === 'markdown' && !this.keeps(field)) {
        views[field.name] = 'source';
      }
    }

    this.views.set(views);
  }

  /** The Visual editor changed something: the field now holds the Markdown it produced. */
  protected setMarkdown(name: string, markdown: string): void {
    const control = this.form.controls[name];
    control.setValue(markdown);
    control.markAsDirty();
  }

  /** The text of a field as typed, for the preview. */
  protected textOf(field: EntityFieldSchema): string {
    return String(this.form.controls[field.name]?.value ?? '');
  }

  /** Sets a boolean field from outside (a toolbar button such as Publish) and marks the form changed; the caller then submits. */
  setFlag(name: string, value: boolean): void {
    const control = this.form.controls[name];
    if (control) {
      control.setValue(value);
      control.markAsDirty();
    }
  }

  submit(): void {
    if (this.form.invalid) {
      return;
    }

    const raw = this.form.getRawValue() as Record<string, unknown>;
    const values: Record<string, string | null> = {};
    for (const field of this.model.schema.fields) {
      const value = raw[field.name];
      values[field.name] = this.kindOf(field) === 'checkbox' ? (value ? 'true' : 'false') : ((value as string | null) ?? '');
    }

    this.rememberValues(values);
    this.save.emit(values);
  }

  private rebuildForm(): void {
    for (const key of Object.keys(this.form.controls)) {
      this.form.removeControl(key);
    }

    for (const field of this.model.schema.fields) {
      const stored = this.model.entity.values[field.name] ?? '';
      const raw = stored === '' ? this.startingValue(field) : stored;
      const value = this.kindOf(field) === 'checkbox' ? raw.toLowerCase() === 'true' : raw;
      this.form.addControl(field.name, new UntypedFormControl({ value, disabled: field.isReadOnly === true }));
    }

    this.protectMarkdown();
  }

  /**
   * A new entity (no id yet) starts a "remember" field, and a choice field, from what was last saved here (this browser only), else
   * from the first choice; an existing entity shows what it holds. Storage can be blocked or empty: then the form just starts blank.
   */
  private startingValue(field: EntityFieldSchema): string {
    if (this.model.entity.entityId) {
      return '';
    }

    let last = '';
    if (field.remember) {
      try {
        last = localStorage.getItem(this.rememberKey(field)) ?? '';
      } catch {
        last = '';
      }
    }

    const usable = (field.choices ?? []).filter((choice) => !this.isDisabledChoice(field, choice));
    return last && !this.isDisabledChoice(field, last) ? last : (usable[0] ?? '');
  }

  private rememberValues(values: Record<string, string | null>): void {
    if (this.model.entity.entityId) {
      return;
    }

    for (const field of this.model.schema.fields.filter((f) => f.remember)) {
      const value = values[field.name];
      if (value) {
        try {
          localStorage.setItem(this.rememberKey(field), value);
        } catch {
          // a blocked store only means no default next time
        }
      }
    }
  }

  private rememberKey(field: EntityFieldSchema): string {
    return `entity.last.${this.model.schema.schemaIri}.${field.name}`;
  }

  /** Fills each pointer field select from the lookup link the server put in the model. */
  private loadOptions(): void {
    this.options.set({});
    for (const field of this.model.schema.fields.filter((f) => !!f.refSchema)) {
      const link = this.model.lookups?.[field.name];
      if (link) {
        this.api.lookup(link).subscribe({
          next: (found) => this.options.update((current) => ({ ...current, [field.name]: found })),
        });
      }
    }
  }
}
