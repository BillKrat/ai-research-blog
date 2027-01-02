// Assessed 2026-10-24 17:37 CT (Claude): automated scan for secrets, injection and unsafe patterns - no finding in this file. See docs/artifacts/Claude-2026-10-24-security-practices-patterns-review.md (ai-research-blog).
import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { DatePipe, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NavigationEnd, RoutesRecognized, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatBadgeModule } from '@angular/material/badge';
import { MatMenuModule } from '@angular/material/menu';
import { SiteNav, SiteService, WidgetZone } from '@adventures/blog-reader';
import { API_BASE_URL, AdminExceptionsService, AdminMenuService, ApiProblemService, AuthService, HealthService, SetupService, SpinnerService } from '@adventures/core';
import { MatTooltipModule } from '@angular/material/tooltip';
import { LabelPipe, LanguageLoader } from '@adventures/entity-ui';
import { ThemeService } from './theme.service';


const CHOICE_KEY = 'adv.colorMode';
const SITE_KEY = 'adv.siteColorMode';

/** Browser storage can be missing or refused (private windows); the page then simply starts from the defaults. */
function readMode(key: string): 'dark' | 'light' | null {
  try {
    const value = localStorage.getItem(key);
    return value === 'dark' || value === 'light' ? value : null;
  } catch {
    return null;
  }
}

function writeMode(key: string, mode: 'dark' | 'light'): void {
  try {
    localStorage.setItem(key, mode);
  } catch {
    // not remembered; the choice still applies for this visit
  }
}

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, DatePipe, FormsModule, MatBadgeModule, MatButtonModule, MatIconModule, MatMenuModule, SiteNav, WidgetZone, MatTooltipModule, LabelPipe],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App implements OnInit {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly adminExceptions = inject(AdminExceptionsService);
  private readonly adminMenu = inject(AdminMenuService);

  private readonly site = inject(SiteService);
  /** The colour theme next to dark or light: the site default until the visitor picks one from the header. */
  protected readonly themes = inject(ThemeService);
  private readonly language = inject(LanguageLoader);
  private readonly setup = inject(SetupService);
  protected readonly apiProblem = inject(ApiProblemService);
  /** The turning gears shown over the page while any screen has asked for them. */
  protected readonly spinner = inject(SpinnerService);
  /** The RSS feed lives on the API (the site is static files); its links point at this site, decided server-side from the tenant. */
  protected readonly feedUrl = `${inject(API_BASE_URL)}/api/public/feed`;
  private readonly documentTitle = inject(Title);
  private readonly location = inject(Location);

  /** The site title, from the settings an administrator edits (the default until they are read). */
  protected readonly title = computed(() => this.site.settings().title);
  protected readonly tagline = computed(() => this.site.settings().tagline);
  /** Dark unless the visitor chose otherwise, or (before they ever did) the last site default this browser saw says light. */
  protected readonly isDark = signal(readMode(CHOICE_KEY) !== 'light' && (readMode(CHOICE_KEY) === 'dark' || readMode(SITE_KEY) !== 'light'));
  /** The address being shown, which decides the layout. */
  private readonly address = signal('/');
  /**
   * True under /admin, and on the profile for a person who has the admin menu: the admin area uses the whole window (menu at the left edge, no widget
   * zones); the public site keeps its reading width.
   */
  protected readonly wide = computed(() => {
    const path = this.address().split(/[?#]/)[0];
    return path.startsWith('/admin') || (path === '/profile' && this.adminMenu.hasMenu());
  });
  protected readonly liveData = signal(false);

  protected readonly isAuthenticated = this.authService.isAuthenticated;
  protected readonly username = this.authService.username;
  protected readonly researchEndsAt = this.authService.researchEndsAt;
  protected readonly researchBusy = signal(false);
  protected readonly researchFailed = signal(false);
  protected researchPassword = '';

  /** Active exceptions in the exception log; only ever above zero for an administrator (the server refuses everyone else). */
  protected readonly activeExceptionCount = this.adminExceptions.activeCount;

  /** The Admin link appears only when the server sent this caller an admin menu (administrators only). */
  protected readonly showAdminLink = this.adminMenu.hasMenu;

  constructor(private readonly healthService: HealthService) {
    effect(() => {
      const title = this.title();
      if (title) {
        this.documentTitle.setTitle(title);
      }
    });
    // Watch the exception count while signed in; the first refusal (not an administrator) ends the polling.
    effect(() => {
      if (this.isAuthenticated()) {
        this.adminExceptions.start();
        this.adminMenu.load();
      } else {
        this.adminExceptions.stop();
        this.adminMenu.clear();
      }
    });

    // The site default (Admin > Settings > ColorMode) applies to a visitor who has not used the toggle; their own choice wins.
    effect(() => {
      const mode = this.site.settings().colorMode;
      if (mode === 'light' || mode === 'dark') {
        writeMode(SITE_KEY, mode);
        if (readMode(CHOICE_KEY) === null) {
          this.isDark.set(mode === 'dark');
        }
      }
    });
    effect(() => this.themes.setSiteDefault(this.site.settings().theme));
    effect(() => this.applyTheme());
    // An allowed analytics script on the public pages only (never in the admin area: a script there could read the administrator's sign-in).
    effect(() => this.applyTrackingScript(this.site.settings().trackingScriptUrl, this.wide()));
  }

  logout(): void {
    this.authService.logout();
    this.router.navigateByUrl('/');
  }

  protected openResearchSession(dialog: HTMLDialogElement): void {
    this.researchPassword = '';
    this.researchFailed.set(false);
    dialog.showModal();
  }

  protected startResearchSession(dialog: HTMLDialogElement): void {
    if (this.researchBusy() || !this.researchPassword) return;
    this.researchBusy.set(true);
    this.researchFailed.set(false);
    const password = this.researchPassword;
    this.researchPassword = '';
    this.authService.startResearchSession(password).subscribe({
      next: () => {
        this.researchBusy.set(false);
        dialog.close();
      },
      error: () => {
        this.researchBusy.set(false);
        this.researchFailed.set(true);
      },
    });
  }

  ngOnInit(): void {
    this.site.get().subscribe();
    // An address that reaches no site is sent to the setup page (the server names no site in this answer).
    this.setup.status().subscribe({
      next: (status) => {
        if (status.needsSetup && !this.router.url.startsWith('/setup')) {
          void this.router.navigateByUrl('/setup');
        }
      },
      error: () => undefined,
    });
    this.language.load().subscribe();
    // leaving the settings screen: read them again, so a title just saved shows without a browser refresh
    // the address being opened: the router does not know it yet while its first screen is still loading
    let lastUrl = this.router.navigated ? this.router.url : this.location.path() || '/';
    this.address.set(lastUrl);
    // The layout (full width with no widget zones in the admin area, the reading column with zones on the public site) changes as soon as the
    // route is recognised, before the new screen opens, so a screen never shows for a moment in the previous area's layout and then jumps.
    this.router.events.pipe(filter((event) => event instanceof RoutesRecognized)).subscribe((event) => {
      this.address.set(event.urlAfterRedirects);
    });
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe((event) => {
      this.address.set(event.urlAfterRedirects);
      if (lastUrl.startsWith('/admin/settings') && !event.urlAfterRedirects.startsWith('/admin/settings')) {
        this.site.refresh();
        this.language.load().subscribe();
      }
      // leaving the language files screen: the table in use may have changed
      if (lastUrl.startsWith('/admin/languages') && !event.urlAfterRedirects.startsWith('/admin/languages')) {
        this.language.load().subscribe();
      }
      lastUrl = event.urlAfterRedirects;
    });
    // one cheap question for the LIVE DATA banner; the health check itself is on the Dashboard
    this.healthService.runtime().subscribe({ next: (info) => this.liveData.set(info.liveData === true), error: () => this.liveData.set(false) });
  }


  toggleTheme(): void {
    this.isDark.update((dark) => !dark);
    writeMode(CHOICE_KEY, this.isDark() ? 'dark' : 'light');
  }

  private applyTrackingScript(url: string | undefined, inAdmin: boolean): void {
    const existing = document.querySelector('script[data-adv-tracking]');
    const wanted = !inAdmin && typeof url === 'string' && url.startsWith('https://') ? url : null;
    if (existing && (wanted === null || existing.getAttribute('src') !== wanted)) {
      existing.remove();
    }

    if (wanted !== null && !document.querySelector('script[data-adv-tracking]')) {
      const script = document.createElement('script');
      script.async = true;
      script.defer = true;
      script.setAttribute('data-adv-tracking', 'true');
      script.src = wanted;
      document.head.appendChild(script);
    }
  }

  private applyTheme(): void {
    document.body.style.colorScheme = this.isDark() ? 'dark' : 'light';
  }
}
