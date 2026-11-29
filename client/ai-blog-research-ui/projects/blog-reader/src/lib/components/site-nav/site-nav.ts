// Assessed 2026-10-24 17:37 CT (Claude): automated scan for secrets, injection and unsafe patterns - no finding in this file. See docs/artifacts/Claude-2026-10-24-security-practices-patterns-review.md (ai-research-blog).
import { DraftBadge } from '../draft-badge/draft-badge';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter, skip } from 'rxjs';
import { PublicContentService, PublicMenuItem } from '../../services/public-content.service';

/**
 * The site menu in the header: Home (only when a front page is pinned), Posts, then the published pages the author chose to show in the list, with their sub-pages.
 * The list comes from the public API (the page tree), so adding a page in the admin adds it here without a client release. It is
 * read again after every navigation: the app never reloads between the admin and the site, so a page published a moment ago must
 * show up the next time the visitor (or the author) moves anywhere, not only after a browser refresh.
 */
@Component({
  selector: 'adv-site-nav',
  imports: [RouterLink, RouterLinkActive, DraftBadge],
  templateUrl: './site-nav.html',
  styleUrl: './site-nav.scss',
})
export class SiteNav implements OnInit {
  private readonly content = inject(PublicContentService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly items = signal<PublicMenuItem[]>([]);

  /** True when a published page is pinned as the front page; without one there is no Home link and the site opens on Posts (as BlogEngine.NET does). */
  protected readonly hasHome = signal(false);

  /** True when the owner switched the Contact plug-in on: a Contact link follows Home. */
  protected readonly hasContact = signal(false);

  ngOnInit(): void {
    // while the first address is still opening, its end brings nothing the load below does not already fetch
    const openingFirstAddress = !this.router.navigated;
    this.load();
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        skip(openingFirstAddress ? 1 : 0),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => this.load());
  }

  private load(): void {
    this.content.menu().subscribe({
      next: (menu) => this.items.set(menu),
      error: () => this.items.set([]),
    });
    this.content.home().subscribe({
      next: (page) => this.hasHome.set(page !== null),
      error: () => this.hasHome.set(false),
    });
    this.content.contact().subscribe({
      next: (info) => this.hasContact.set(info?.enabled === true),
      error: () => this.hasContact.set(false),
    });
  }
}
