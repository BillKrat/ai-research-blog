import { preview } from './context-preview';
import type { EntityDataModel } from '@adventures/core';
import { HttpClient, HttpContext, HttpEventType } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Subscription } from 'rxjs';
import { API_BASE_URL, REQUEST_TIMEOUT_MS } from '@adventures/core';
import { LabelPipe } from '@adventures/entity-ui';
import { ConversationEntry, ConversationService } from '../../services/conversation.service';

interface EvidenceSource { key: string; label: string; referenceLabel: string; referenceHint?: string }
interface EvidencePreview { text: string | null; message: string | null }
interface Settings { enabled: boolean; provider: string; model: string; evidenceSources?: EvidenceSource[] }
interface Turn { role: 'user' | 'assistant'; text: string }

@Component({
  selector: 'adv-collaboration-chat',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatTooltipModule, LabelPipe],
  templateUrl: './collaboration-chat.html',
  styleUrl: './collaboration-chat.scss',
})
export class CollaborationChat {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly comments = inject(ConversationService);
  private readonly destroy = inject(DestroyRef);
  readonly itemId = input.required<string>();
  readonly titleText = input('');
  readonly body = input('');
  readonly entries = input<ConversationEntry[]>([]);
  readonly posted = output<ConversationEntry>();
  readonly visible = signal(false);
  readonly settings = signal<Settings | null>(null);
  readonly turns = signal<Turn[]>([]);
  readonly pending = signal('');
  readonly busy = signal<'answer' | 'summary' | 'post' | null>(null);
  readonly feedback = signal('');
  private request?: Subscription;
  private evidenceRequest?: Subscription;
  private readonly evidenceSelection = signal('');
  private readonly reviewedEvidence = signal<{ endpoint: string; result: EvidencePreview } | null>(null);
  readonly evidenceBusy = signal(false);
  readonly evidenceSources = computed(() => this.settings()?.evidenceSources ?? []);
  readonly evidenceSource = computed(() => this.evidenceSources().find(source => source.key === this.evidenceSelection()) ?? this.evidenceSources()[0]);
  readonly evidencePreview = computed(() => {
    const reviewed = this.reviewedEvidence();
    return reviewed?.endpoint === this.endpoint() ? reviewed.result : null;
  });
  evidenceReference = '';
  message = '';
  summary = '';
  readonly saved = input<EntityDataModel>();
  includeContext = true;
  custom: string | null = null;
  readonly excluded = signal(new Set<string>());
  readonly preview = computed(() => preview(this.saved(), this.titleText(), this.body(), this.entries(), this.excluded()));
  get context(): string { return this.custom ?? this.preview().text; }

  toggle(name: string): void {
    const next = new Set(this.excluded());
    if (!next.delete(name)) next.add(name);
    this.excluded.set(next);
  }
  readonly endpoint = computed(() => this.api + '/api/collaboration/' + encodeURIComponent(this.itemId()) + '/chat');

  open(): void {
    this.visible.set(true);
    if (this.settings()) return;
    this.http.get<Settings>(this.endpoint()).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: settings => this.settings.set(settings),
      error: () => this.feedback.set('Chat settings unavailable. Close and reopen to retry.'),
    });
  }

  selectContext(include: boolean): void {
    this.includeContext = include;
  }

  clear(): void {
    if (this.busy() || !window.confirm('Clear this chat, its notes and the unposted summary?')) return;
    this.turns.set([]);
    this.message = this.summary = '';
    this.custom = null;
    this.excluded.set(new Set());
    this.includeContext = false;
    this.evidenceRequest?.unsubscribe();
    this.evidenceBusy.set(false);
    this.evidenceReference = '';
    this.reviewedEvidence.set(null);
    this.feedback.set('');
  }

  selectEvidenceSource(key: string): void {
    this.evidenceSelection.set(key);
    this.editEvidenceReference('');
  }

  editEvidenceReference(reference: string): void {
    this.evidenceReference = reference;
    this.reviewedEvidence.set(null);
  }

  lookupEvidence(): void {
    const source = this.evidenceSource();
    const reference = this.evidenceReference.trim();
    if (!source || !reference || reference.length > 64 || this.evidenceBusy()) return;
    const endpoint = this.endpoint();
    this.reviewedEvidence.set(null);
    this.evidenceBusy.set(true);
    this.evidenceRequest = this.http.get<EvidencePreview>(`${endpoint}/evidence/${encodeURIComponent(source.key)}`, {
      params: { reference },
    }).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: result => {
        this.reviewedEvidence.set({ endpoint, result });
        this.evidenceBusy.set(false);
      },
      error: () => {
        this.reviewedEvidence.set({ endpoint, result: { text: null, message: 'Evidence lookup unavailable.' } });
        this.evidenceBusy.set(false);
      },
    });
  }

  addEvidenceToMessage(): void {
    const text = this.evidencePreview()?.text;
    if (!this.settings()?.enabled || this.busy() || !text) return;
    const draft = [this.message.trimEnd(), text].filter(Boolean).join('\n\n');
    if (draft.length > 8000) {
      this.feedback.set('Shorten your message before adding the evidence.');
      return;
    }
    this.message = draft;
    this.reviewedEvidence.set(null);
    this.feedback.set('Evidence added to your draft. Review the message before sending.');
  }

  stop(): void {
    this.request?.unsubscribe();
    this.pending.set('');
    this.busy.set(null);
  }

  send(summarize = false): void {
    const settings = this.settings();
    const text = this.message.trim();
    if (!settings || this.busy() || (!summarize && !text) || (summarize && !this.turns().length)) return;
    const turns: Turn[] = summarize ? this.turns() : [...this.turns(), { role: 'user', text }];
    // Reserve space for a complete answer so a final summary always fits.
    const answering = settings.enabled && !summarize;
    if (turns.length > (answering ? 39 : 40) || turns.reduce((sum, t) => sum + t.text.length, 0) > (answering ? 24000 : 32000)) {
      this.feedback.set('Chat limit reached. Save a comment and clear this discussion.');
      return;
    }
    this.feedback.set('');
    if (!settings.enabled) {
      if (summarize) return;
      this.turns.set(turns);
      this.message = '';
      return;
    }
    if (summarize && this.summary.trim() && !window.confirm('Replace the draft after the new summary arrives?')) return;
    this.busy.set(summarize ? 'summary' : 'answer');
    let offset = 0;
    let answer = '';
    const fail = (reason: string) => {
      this.stop();
      this.feedback.set(reason);
    };
    this.request = this.http.post(this.endpoint(), {
      turns, summarize, context: this.includeContext ? this.context : '', provider: settings.provider, model: settings.model,
    }, {
      observe: 'events', responseType: 'text', reportProgress: true, context: new HttpContext().set(REQUEST_TIMEOUT_MS, 100000),
    }).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: event => {
        const final = event.type === HttpEventType.Response;
        const data = final ? event.body ?? '' : event.type === HttpEventType.DownloadProgress ? event.partialText : undefined;
        if (data === undefined) return;
        try {
          let end: number;
          while ((end = data.indexOf('\n', offset)) >= 0) {
            const part = JSON.parse(data.slice(offset, end));
            if (part.done && !final) return;
            offset = end + 1;
            if (part.failed) {
              switch (part.reason) {
                case 'request': return fail('Provider rejected the request. Check the API model ID and supported options.');
                case 'access': return fail('Provider denied access. Check the API key and model permissions.');
                case 'limit': return fail('Provider limit reached. Check usage and available credit.');
                default: throw new Error();
              }
            }
            if (part.done) {
              if (!answer.trim()) throw new Error();
              if (summarize) this.summary = answer;
              else {
                this.turns.set([...turns, { role: 'assistant', text: answer }]);
                this.message = '';
              }
              this.busy.set(null);
              this.pending.set('');
              return;
            }
            if (typeof part.text !== 'string') throw new Error();
            answer += part.text;
          }
          if (this.busy()) {
            if (final) throw new Error();
            this.pending.set(answer);
          }
        } catch {
          fail('The provider did not finish. Your draft is still here.');
        }
      },
      error: error => fail(error.status === 429 ? 'Hourly chat limit reached.' : 'Chat unavailable. Your draft is still here.'),
    });
  }

  post(): void {
    const text = this.summary.trim();
    if (this.busy() || !text || text.length > 8000) return;
    this.busy.set('post');
    this.feedback.set('');
    this.comments.add(this.itemId(), text, 'Comment', 'collaboration').pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: entry => {
        this.posted.emit(entry);
        this.summary = '';
        this.busy.set(null);
        this.feedback.set('Comment added to the conversation.');
      },
      error: () => {
        this.busy.set(null);
        this.feedback.set('Could not confirm the save. Check the conversation before retrying.');
      },
    });
  }
}
