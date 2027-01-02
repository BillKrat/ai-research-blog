// Assessed 2026-10-24 17:37 CT (Claude): automated scan for secrets, injection and unsafe patterns - no finding in this file. See docs/artifacts/Claude-2026-10-24-security-practices-patterns-review.md (ai-research-blog).
import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, Subscription, switchMap, tap } from 'rxjs';
import { API_BASE_URL } from '../api-base-url';

export interface TokenResponse {
  accessToken: string;
  expiresAtUtc: string;
  mustChangePassword: boolean;
}

interface ResearchToken {
  accessToken: string;
  expiresAtUtc: string;
  endsAtUtc: string;
  proof?: string | null;
}

// Token kept in sessionStorage: readable by any script on the page (XSS), and there is no refresh token. A normal
// SPA trade-off at this stage, reviewed and accepted 2026-10-11 (docs/Claude-review-2026-10-architecture-baseline.md
// F-18); revisit with refresh tokens or an HttpOnly cookie before real user data.
const TOKEN_STORAGE_KEY = 'auth.accessToken';
const EXPIRY_STORAGE_KEY = 'auth.expiresAtUtc';
const USERNAME_STORAGE_KEY = 'auth.username';
const RETURN_STORAGE_KEY = 'auth.returnUrl';
const MUST_CHANGE_STORAGE_KEY = 'auth.mustChangePassword';
const RESEARCH_END_STORAGE_KEY = 'auth.researchEndsAtUtc';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly apiUrl = inject(API_BASE_URL);
  private readonly http = inject(HttpClient);

  private readonly _accessToken = signal<string | null>(sessionStorage.getItem(TOKEN_STORAGE_KEY));
  readonly accessToken = this._accessToken.asReadonly();
  readonly isAuthenticated = () => !!this._accessToken() && !this.isExpired();
  private readonly _researchEndsAt = signal(sessionStorage.getItem(RESEARCH_END_STORAGE_KEY));
  readonly researchEndsAt = this._researchEndsAt.asReadonly();
  private researchProof: string | null = null;
  private renewalTimer?: ReturnType<typeof setTimeout>;
  private renewalRequest?: Subscription;

  // The JWT's `sub` claim is the user's GUID, not their username - see
  // docs/SESSION_HANDOFF.md's 2026-09-23 "NEXT UP" entry, gap 1. Rather than decode the JWT
  // client-side (fragile - the username claim lands under a long XML-namespace URI key, an
  // Adventures.Security implementation detail this client shouldn't depend on), this fetches
  // GET /api/auth/whoami right after login, which already resolves it server-side. Zero backend
  // changes needed - the chosen alternative (adding UserName to TokenResponse) would have required
  // a new Adventures.Identity method/package version just for this.
  private readonly _username = signal<string | null>(sessionStorage.getItem(USERNAME_STORAGE_KEY));
  readonly username = this._username.asReadonly();

  // True while the person must change their password before anything else. The server enforces it (403 password_change_required on every other
  // call) and the route guard holds the person to the profile page; it is kept for this browser tab so a reload does not forget it.
  private readonly _mustChangePassword = signal(sessionStorage.getItem(MUST_CHANGE_STORAGE_KEY) === '1');
  readonly mustChangePassword = this._mustChangePassword.asReadonly();

  /** The server said the password must be changed first (or the sign-in response did): hold the person to the password form. */
  requirePasswordChange(): void {
    this._mustChangePassword.set(true);
    sessionStorage.setItem(MUST_CHANGE_STORAGE_KEY, '1');
  }

  private clearPasswordChange(): void {
    this._mustChangePassword.set(false);
    sessionStorage.removeItem(MUST_CHANGE_STORAGE_KEY);
  }

  login(userName: string, password: string): Observable<string> {
    return this.http
      .post<TokenResponse>(`${this.apiUrl}/api/auth/token`, { userName, password })
      .pipe(
        tap((response) => {
          this.clearResearchSession();
          this.saveToken(response.accessToken, response.expiresAtUtc);
          if (response.mustChangePassword) {
            this.requirePasswordChange();
          } else {
            this.clearPasswordChange();
          }
        }),
        switchMap(() => this.http.get(`${this.apiUrl}/api/auth/whoami`, { responseType: 'text' })),
        tap((username) => {
          this._username.set(username);
          sessionStorage.setItem(USERNAME_STORAGE_KEY, username);
        }),
      );
  }

  startResearchSession(password: string): Observable<ResearchToken> {
    const prior = this.accessToken();
    return this.http.post<ResearchToken>(`${this.apiUrl}/api/auth/research-session`, { password }).pipe(
      tap(response => {
        if (prior !== this.accessToken() || !response.proof) return;
        this.researchProof = response.proof;
        this._researchEndsAt.set(response.endsAtUtc);
        sessionStorage.setItem(RESEARCH_END_STORAGE_KEY, response.endsAtUtc);
        this.saveToken(response.accessToken, response.expiresAtUtc);
        this.scheduleRenewal();
      }),
    );
  }

  private scheduleRenewal(): void {
    clearTimeout(this.renewalTimer);
    const expires = Date.parse(sessionStorage.getItem(EXPIRY_STORAGE_KEY) ?? '');
    const end = Date.parse(this._researchEndsAt() ?? '');
    const remaining = expires - Date.now();
    if (!this.researchProof || expires >= end || !(remaining > 0)) return;
    const advance = Math.min(120_000, Math.max(500, remaining / 5));
    this.renewalTimer = setTimeout(() => this.renewResearchSession(), Math.max(0, remaining - advance));
  }

  private renewResearchSession(): void {
    const prior = this.accessToken();
    const proof = this.researchProof;
    if (!prior || !proof || this.isExpired()) return;
    this.renewalRequest = this.http.post<ResearchToken>(`${this.apiUrl}/api/auth/research-session/renew`, { proof }).subscribe({
      next: response => {
        if (prior !== this.accessToken()) return;
        this.saveToken(response.accessToken, response.expiresAtUtc);
        this.scheduleRenewal();
      },
      error: error => {
        if (prior === this.accessToken() && !this.isExpired() && (error.status === 0 || error.status === 429 || error.status >= 500)) {
          this.renewalTimer = setTimeout(() => this.renewResearchSession(), 15_000);
        }
      },
    });
  }

  private saveToken(token: string, expiresAtUtc: string): void {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    sessionStorage.setItem(EXPIRY_STORAGE_KEY, expiresAtUtc);
    this._accessToken.set(token);
  }

  private clearResearchSession(): void {
    clearTimeout(this.renewalTimer);
    this.renewalRequest?.unsubscribe();
    this.researchProof = null;
    this._researchEndsAt.set(null);
    sessionStorage.removeItem(RESEARCH_END_STORAGE_KEY);
  }

  /** Changes the signed-in user's own password; on success the "must change" reminder goes away. The current password is re-checked by the server. */
  changePassword(currentPassword: string, newPassword: string): Observable<void> {
    return this.http
      .post<void>(`${this.apiUrl}/api/auth/change-password`, { currentPassword, newPassword })
      .pipe(tap(() => this.clearPasswordChange()));
  }

  /** Remembers the page to return to after a forced password change (kept for this browser tab only). */
  rememberReturnUrl(url: string): void {
    sessionStorage.setItem(RETURN_STORAGE_KEY, url);
  }

  /** The remembered page, once: reading it forgets it. */
  takeReturnUrl(): string | null {
    const url = sessionStorage.getItem(RETURN_STORAGE_KEY);
    sessionStorage.removeItem(RETURN_STORAGE_KEY);
    return url;
  }

  logout(): void {
    const token = this.accessToken();
    const revoke = this._researchEndsAt() && token && !this.isExpired();
    this.clearResearchSession();
    this._accessToken.set(null);
    this._username.set(null);
    this.clearPasswordChange();
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    sessionStorage.removeItem(EXPIRY_STORAGE_KEY);
    sessionStorage.removeItem(USERNAME_STORAGE_KEY);
    sessionStorage.removeItem(RETURN_STORAGE_KEY);
    if (revoke) {
      this.http.delete(`${this.apiUrl}/api/auth/research-session`, { headers: { Authorization: `Bearer ${token}` } })
        .subscribe({ error: () => undefined });
    }
  }

  private isExpired(): boolean {
    const expiresAtUtc = sessionStorage.getItem(EXPIRY_STORAGE_KEY);
    if (!expiresAtUtc) {
      return true;
    }
    const researchEnd = this._researchEndsAt();
    return new Date(expiresAtUtc).getTime() <= Date.now() || !!researchEnd && Date.parse(researchEnd) <= Date.now();
  }
}
