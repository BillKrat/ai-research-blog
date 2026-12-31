import type { EntityDataModel } from '@adventures/core';
// Assessed 2026-10-24 17:37 CT (Claude): automated scan for secrets, injection and unsafe patterns - no finding in this file. See docs/artifacts/Claude-2026-10-24-security-practices-patterns-review.md (ai-research-blog).
import { CollaborationChat } from './collaboration-chat';
import { DatePipe } from '@angular/common';
import { Component, ElementRef, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { LabelPipe, MarkdownContent } from '@adventures/entity-ui';
import { describeApiError, EntityAction, EntityApiService, MediaService } from '@adventures/core';
import { ConversationBase, ConversationEntry, ConversationService } from '../../services/conversation.service';

/**
 * The conversation under a post: the questions, answers and decisions, oldest first, and a box to add to them. It is the durable
 * record of the collaboration (the same thread Claude reads and answers through its tools). Administrators only: the server refuses anyone else.
 *
 * Under a collaboration item a reply has a type, chosen in one drop-down (Comment, Question, Approve, Change request, Backlog, Decision);
 * Approve and Change request also run the review action, and only when Send is pressed. Whoever wrote a reply can correct it, which never
 * runs an action. Under a post there are quick replies instead: <b>Approve</b> approves the post and notes it in the thread in one tap, <b>Change request</b> starts a
 * reply that, when sent, also sends the post back with a request for changes, and <b>Ask</b> starts a question. They use the actions
 * the server offered for this post (links it supplied), so a post that is not under review simply has no Approve or Change request.
 */
@Component({
  selector: 'adv-conversation',
  imports: [CollaborationChat, DatePipe, FormsModule, MatButtonModule, MatIconModule, MatTooltipModule, LabelPipe, MarkdownContent],
  templateUrl: './conversation.html',
  styleUrl: './conversation.scss',
})
export class Conversation {
  private readonly conversation = inject(ConversationService);
  private readonly entityApi = inject(EntityApiService);
  private readonly media = inject(MediaService);
  private readonly host = inject(ElementRef<HTMLElement>);

  readonly saved = input<EntityDataModel>();
  readonly itemTitle = input('');
  readonly itemBody = input('');
  readonly postId = input.required<string>();
  /** Whether the conversation hangs under a post or a collaboration item (selects the API route). */
  readonly base = input<ConversationBase>('posts');

  /** The actions the server offered for this post (Approve and Request changes appear while it is under review). */
  readonly actions = input<EntityAction[]>([]);

  /** The post's review state changed (an Approve or Change request was sent): the host should read the post again. */
  readonly changed = output<void>();

  protected readonly entries = signal<ConversationEntry[]>([]);
  protected readonly errors = signal<string[]>([]);
  protected readonly sending = signal(false);
  private reply = '';

  /**
   * The reply being written. It is kept in the browser for this item (a per-viewer convenience, never sent anywhere), so leaving the page
   * or reloading loses nothing, and forgotten when the box is emptied or the reply is sent. A browser that refuses storage just works without it.
   */
  protected get text(): string {
    return this.reply;
  }

  protected set text(value: string) {
    this.reply = value;
    this.saveDraft(value);
  }

  private draftKey(): string {
    return `adv.reply-draft.${this.base()}.${this.postId()}`;
  }

  private saveDraft(value: string): void {
    try {
      if (value === '') {
        localStorage.removeItem(this.draftKey());
      } else {
        localStorage.setItem(this.draftKey(), value);
      }
    } catch {
      // storage is a convenience only
    }
  }

  private restoreDraft(): void {
    try {
      this.reply = localStorage.getItem(this.draftKey()) ?? '';
    } catch {
      this.reply = '';
    }
  }
  /** The type of the reply being written under a collaboration item. */
  protected replyKind = 'Comment';

  private static readonly kindNames: Record<string, string> = {
    Comment: 'Comment',
    Question: 'Question',
    Approval: 'Approve',
    ChangeRequest: 'Change request',
    Backlog: 'Backlog',
    Decision: 'Decision',
  };

  /** The review action a type stands for; the other types only label the reply. */
  private static readonly reviewActions: Record<string, string> = { Approval: 'approve', ChangeRequest: 'request-changes' };

  protected kindName(kind: string): string {
    return Conversation.kindNames[kind] ?? kind;
  }

  protected replyKinds(): string[] {
    return Object.keys(Conversation.kindNames).filter((kind) => !Conversation.reviewActions[kind] || this.actionLink(Conversation.reviewActions[kind]) !== null);
  }

  /** The types an existing reply can have: an approval or a change request stays what it was, and nothing can be edited into one. */
  protected editableKinds(kind: string): string[] {
    return Conversation.reviewActions[kind] ? [] : Object.keys(Conversation.kindNames).filter((k) => !Conversation.reviewActions[k]);
  }

  protected readonly editing = signal<string | null>(null);
  protected editText = '';
  protected editKind = 'Comment';

  protected startEdit(entry: ConversationEntry): void {
    this.editText = entry.body;
    this.editKind = entry.kind;
    this.errors.set([]);
    this.editing.set(entry.id);
  }

  protected saveEdit(): void {
    const id = this.editing();
    const body = this.editText.trim();
    if (!id || !body || this.sending()) {
      return;
    }

    this.begin();
    this.conversation.edit(this.postId(), id, body, this.editKind, this.base()).subscribe({
      next: (saved) => {
        this.entries.update((all) => all.map((entry) => (entry.id === id ? saved : entry)));
        this.editing.set(null);
        this.sending.set(false);
      },
      error: (error) => this.fail(error),
    });
  }
  protected requestingChange = signal(false);
  protected approving = signal(false);
  protected readonly previewing = signal(false);
  protected readonly uploading = signal(false);

  /** Uploads the chosen image and inserts the Markdown that shows it where the cursor is in the reply box (at the end when the box is not focused). */
  protected insertImage(event: Event): void {
    const area = (this.host.nativeElement as HTMLElement).querySelector('textarea[name="text"]') as HTMLTextAreaElement | null;
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }

    this.uploading.set(true);
    this.errors.set([]);
    this.media.upload(file).subscribe({
      next: (item) => {
        const start = area ? area.selectionStart : this.text.length;
        const end = area ? area.selectionEnd : this.text.length;
        const before = this.text.slice(0, start);
        const lead = before.length > 0 && !before.endsWith('\n') ? '\n' : '';
        this.text = `${before}${lead}${item.markdown}\n${this.text.slice(end)}`;
        this.uploading.set(false);
      },
      error: (error) => {
        this.errors.set(describeApiError(error, 'Could not upload that image.'));
        this.uploading.set(false);
      },
    });
  }

  constructor() {
    effect(() => this.load(this.postId()));
  }

  protected actionLink(name: string): string | null {
    return this.actions().find((a) => a.name === name)?.link ?? null;
  }

  /** Takes a change request back: the item returns to review and the quick replies come back. */
  protected withdraw(): void {
    const link = this.actionLink('withdraw-changes');
    if (!link || this.sending()) {
      return;
    }

    this.begin();
    this.entityApi.runAction(link).subscribe({
      next: () => {
        this.sending.set(false);
        this.changed.emit();
      },
      error: (error) => this.fail(error),
    });
  }

  /**
   * Start a reply that, when sent, also approves the post (the way Change request works): whatever is already typed in the box stays and is sent
   * as the approval note, so nothing typed is lost. Nothing is approved until Send is pressed.
   */
  protected approve(): void {
    this.approving.set(true);
    this.requestingChange.set(false);
    this.previewing.set(false);
    if (!this.text.trim()) {
      this.text = 'Approved: ';
    }
  }

  /** Start a reply that, when sent, also sends the post back with a request for changes. */
  protected changeRequest(): void {
    this.approving.set(false);
    this.requestingChange.set(true);
    this.previewing.set(false);
    if (!this.text.trim()) {
      this.text = 'Change request: ';
    }
  }

  /** Start a question. */
  protected ask(): void {
    this.requestingChange.set(false);
    this.approving.set(false);
    this.previewing.set(false);
    if (!this.text.trim()) {
      this.text = 'Question: ';
    }
  }

  /** Put the cursor in the reply box: a plain comment on a post, nothing prefixed and nothing else changed. */
  protected addComment(): void {
    this.requestingChange.set(false);
    this.approving.set(false);
    this.previewing.set(false);
    // with something already written, this button is the one that adds it; with an empty box it just puts the cursor there
    if (this.text.trim()) {
      this.send();
      return;
    }

    const area = () => (this.host.nativeElement as HTMLElement).querySelector('textarea[name="text"]') as HTMLTextAreaElement | null;
    // the box is hidden while previewing: focus it once it is back
    if (area()) {
      area()!.focus();
    } else {
      setTimeout(() => area()?.focus());
    }
  }

  /** Start a backlog entry: a plain comment that Claude reads at the start of its next session and adds to the backlog. No review state changes. */
  protected backlog(): void {
    this.requestingChange.set(false);
    this.approving.set(false);
    this.previewing.set(false);
    if (!this.text.trim()) {
      this.text = 'Backlog: ';
    }
  }

  protected send(): void {
    const item = this.base() === 'collaboration';
    const kind = item ? this.replyKind : 'Comment';
    const body = this.text.trim() || (kind === 'Approval' ? 'Approved.' : '');
    if (!body || this.sending()) {
      return;
    }

    const action = item ? Conversation.reviewActions[kind] : this.requestingChange() ? 'request-changes' : this.approving() ? 'approve' : undefined;
    const review = action ? this.actionLink(action) : null;
    if (item && action && !review) {
      this.errors.set(['This item can no longer be approved or sent back from here. Choose another reply type.']);
      return;
    }

    this.begin();
    // read before the reply is sent: sending clears the flag, and a change request is the one reply that changes the post's review state
    const sendIt = () => this.post(body, kind, () => {
      if (action) {
        this.changed.emit();
      }
    });
    if (review) {
      this.entityApi.runAction(review).subscribe({ next: sendIt, error: (error) => this.fail(error) });
    } else {
      sendIt();
    }
  }

  private begin(): void {
    this.sending.set(true);
    this.errors.set([]);
  }

  private post(text: string, kind: string, done: () => void): void {
    this.conversation.add(this.postId(), text, kind, this.base()).subscribe({
      next: (entry) => {
        this.entries.update((all) => [...all, entry]);
        this.text = '';
        this.replyKind = 'Comment';
        this.requestingChange.set(false);
        this.approving.set(false);
        this.previewing.set(false);
        this.sending.set(false);
        done();
      },
      error: (error) => this.fail(error),
    });
  }

  private fail(error: unknown): void {
    this.errors.set(describeApiError(error, 'Could not do that.'));
    this.sending.set(false);
  }

  private readonly chat = viewChild(CollaborationChat);

  openChat(): void {
    this.chat()?.open();
  }

  protected appendComment(comment: ConversationEntry): void {
    this.entries.update(entries => [...entries, comment]);
  }

  private load(postId: string): void {
    this.entries.set([]);
    this.restoreDraft();
    this.previewing.set(false);
    this.replyKind = 'Comment';
    this.editing.set(null);
    this.errors.set([]);
    this.conversation.list(postId, this.base()).subscribe({
      next: (all) => {
        if (this.postId() === postId) this.entries.set(all);
      },
      error: (error) => this.errors.set(describeApiError(error, 'Could not load the conversation.')),
    });
  }
}
