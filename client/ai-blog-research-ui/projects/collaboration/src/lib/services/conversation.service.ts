// Assessed 2026-10-24 17:37 CT (Claude): automated scan for secrets, injection and unsafe patterns - no finding in this file. See docs/artifacts/Claude-2026-10-24-security-practices-patterns-review.md (ai-research-blog).
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '@adventures/core';

/** One entry of the conversation under a post (the server sets the author and the time). */
export interface ConversationEntry {
  id: string;
  author: string;
  kind: 'Comment' | 'Decision' | string;
  created: string;
  body: string;
  /** When the author last corrected it; absent for one never edited. */
  edited?: string | null;
  /** Whether the signed-in reader wrote it (the server decides). */
  canEdit?: boolean;
}

/** A decision with the post it was recorded under. */
export interface DecisionEntry {
  id: string;
  postId: string;
  postTitle: string;
  postSlug: string;
  author: string;
  created: string;
  body: string;
  /** Whether the decision sits under a post or a collaboration item. */
  source?: string;
}

/** What a conversation hangs under: a post or a collaboration item (the API route differs, the conversation is the same). */
export type ConversationBase = 'posts' | 'collaboration';

/** The conversation under a post, for administrators: read it, add to it, correct one's own replies. */
@Injectable({ providedIn: 'root' })
export class ConversationService {
  private readonly apiUrl = inject(API_BASE_URL);
  private readonly http = inject(HttpClient);

  list(postId: string, base: ConversationBase = 'posts'): Observable<ConversationEntry[]> {
    return this.http.get<ConversationEntry[]>(`${this.apiUrl}/api/${base}/${encodeURIComponent(postId)}/comments`);
  }

  /** Every decision recorded under any post, newest first, each with its post. */
  decisions(): Observable<DecisionEntry[]> {
    return this.http.get<DecisionEntry[]>(`${this.apiUrl}/api/decisions`);
  }

  edit(postId: string, entryId: string, text: string, kind: string, base: ConversationBase = 'posts'): Observable<ConversationEntry> {
    return this.http.put<ConversationEntry>(`${this.apiUrl}/api/${base}/${encodeURIComponent(postId)}/comments/${encodeURIComponent(entryId)}`, { text, kind });
  }

  add(postId: string, text: string, kind: string, base: ConversationBase = 'posts'): Observable<ConversationEntry> {
    return this.http.post<ConversationEntry>(`${this.apiUrl}/api/${base}/${encodeURIComponent(postId)}/comments`, { text, kind });
  }
}
