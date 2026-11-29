// Assessed 2026-10-24 17:37 CT (Claude): automated scan for secrets, injection and unsafe patterns - no finding in this file. See docs/artifacts/Claude-2026-10-24-security-practices-patterns-review.md (ai-research-blog).
import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, catchError, of, shareReplay, tap } from 'rxjs';
import { API_BASE_URL } from '@adventures/core';

/** What the browser needs of the site settings (an administrator edits them under Admin > Settings). */
export interface SiteSettings {
  title: string;
  tagline: string;
  postsPerPage: number;
  /** False when comments are switched off for the whole site (an older API sends nothing, which means on). */
  commentsEnabled?: boolean;
  /** False when new comments are published at once (an older API sends nothing, which means they wait for approval). */
  commentsModerate?: boolean;
  /** One https analytics script the operator allowed (empty or missing: none). Loaded on public pages only. */
  trackingScriptUrl?: string;
  /** The look a visitor starts with until they use the header toggle (an older API sends nothing, which means dark). */
  colorMode?: 'dark' | 'light';
  /** The colour theme a visitor starts with, one of the Material palette names (an older API sends nothing, which means azure). */
  theme?: string;
}

const DEFAULT_TITLE = 'AI Research Blog';
const BRAND_KEY = 'adv.siteBrand';

/** The name and tagline this browser last saw for this address, so a returning visitor never sees another name first. Storage may be refused. */
function rememberedBrand(): { title: string; tagline: string } {
  try {
    const kept = JSON.parse(localStorage.getItem(BRAND_KEY) ?? 'null') as { title?: unknown; tagline?: unknown } | null;
    if (typeof kept?.title === 'string' && typeof kept.tagline === 'string') {
      return { title: kept.title, tagline: kept.tagline };
    }
  } catch {
    // nothing remembered
  }

  return { title: '', tagline: '' };
}

function rememberBrand(settings: SiteSettings): void {
  try {
    localStorage.setItem(BRAND_KEY, JSON.stringify({ title: settings.title, tagline: settings.tagline }));
  } catch {
    // not remembered; the next visit starts blank
  }
}

/**
 * The site title, tagline and page size from the anonymous <c>/api/public/site</c>. Read once and shared. Until it is read the page shows
 * the name this browser last saw, or none: never a stand-in that the real one then replaces. A failure with nothing remembered falls back
 * to a default name so the site never waits on it. <see cref="refresh"/> reads it again (after an administrator changed a setting).
 */
@Injectable({ providedIn: 'root' })
export class SiteService {
  private readonly apiUrl = inject(API_BASE_URL);
  private readonly http = inject(HttpClient);
  private request: Observable<SiteSettings> | null = null;

  readonly settings = signal<SiteSettings>({ ...rememberedBrand(), postsPerPage: 10 });

  /** The settings, loaded on first use and then served from memory. */
  get(): Observable<SiteSettings> {
    this.request ??= this.http.get<SiteSettings>(`${this.apiUrl}/api/public/site`).pipe(
      tap((loaded) => {
        this.settings.set(loaded);
        rememberBrand(loaded);
      }),
      catchError(() => {
        if (!this.settings().title) {
          this.settings.update((current) => ({ ...current, title: DEFAULT_TITLE }));
        }

        return of(this.settings());
      }),
      shareReplay(1),
    );
    return this.request;
  }

  refresh(): void {
    this.request = null;
    this.get().subscribe();
  }
}
