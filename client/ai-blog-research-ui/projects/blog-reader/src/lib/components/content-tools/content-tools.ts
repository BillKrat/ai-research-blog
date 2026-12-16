// Assessed 2026-10-24 17:37 CT (Claude): automated scan for secrets, injection and unsafe patterns - no finding in this file. See docs/artifacts/Claude-2026-10-24-security-practices-patterns-review.md (ai-research-blog).
import { Component, OnInit, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router } from '@angular/router';
import { AuthService, describeApiError, EntityApiService, ProfileService } from '@adventures/core';
import { LabelPipe } from '@adventures/entity-ui';

/**
 * Add, Edit and Delete for the post or page a signed-in user is reading. Anonymous visitors see nothing. The public API carries
 * no ids, so Edit and Delete ask the admin API for the id of this slug when they are used. Each button is shown only when the
 * person holds the right for it (the server still refuses anyone who does not): a page needs one right to create, change and
 * delete; for a post the server says whether this person may change or delete it (own versus any), so an author holding only the own rights
 * sees Edit and Delete on a post they wrote and not on anyone else's.
 */
@Component({
  selector: 'adv-content-tools',
  imports: [MatButtonModule, MatIconModule, MatTooltipModule, LabelPipe],
  templateUrl: './content-tools.html',
  styleUrl: './content-tools.scss',
})
export class ContentTools implements OnInit {
  private readonly api = inject(EntityApiService);
  private readonly router = inject(Router);
  private readonly profile = inject(ProfileService);
  protected readonly auth = inject(AuthService);

  /** Which collection the content belongs to: the admin segment and the noun on the buttons. */
  readonly kind = input.required<'posts' | 'pages'>();
  readonly slug = input.required<string>();

  private readonly rights = signal<ReadonlySet<string>>(new Set());

  /** For a post: what the server says about this post for this person (own versus any is decided there), once asked. */
  private readonly reach = signal<{ id: string; canEdit: boolean; canDelete: boolean } | null>(null);

  ngOnInit(): void {
    if (this.auth.isAuthenticated()) {
      this.profile.getMyRights().subscribe({
        next: (mine) => {
          this.rights.set(new Set(mine.rights.map((right) => right.name)));
          this.askAboutThisPost();
        },
        error: () => this.rights.set(new Set()),
      });
    }
  }

  /** A person who may change only their own posts sees Edit and Delete on a post they wrote; the server answers which. */
  private askAboutThisPost(): void {
    const mayChange = ['posts.edit.own', 'posts.edit.any', 'posts.delete.own', 'posts.delete.any'].some((right) => this.rights().has(right));
    if (this.kind() !== 'posts' || !mayChange) {
      return;
    }

    this.api.idBySlug('/api/posts', this.slug()).subscribe({
      next: (found) => this.reach.set({ id: found.id, canEdit: found.canEdit === true, canDelete: found.canDelete === true }),
      error: () => this.reach.set(null),
    });
  }

  protected get canAdd(): boolean {
    return this.rights().has(this.kind() === 'posts' ? 'posts.create' : 'pages.edit');
  }

  protected get canEdit(): boolean {
    return this.kind() === 'posts' ? (this.reach()?.canEdit ?? false) : this.rights().has('pages.edit');
  }

  protected get canDelete(): boolean {
    return this.kind() === 'posts' ? (this.reach()?.canDelete ?? false) : this.rights().has('pages.edit');
  }

  /** Where to go after a delete (the content it showed no longer exists). */
  readonly deleted = output<void>();

  protected get noun(): string {
    return this.kind() === 'posts' ? 'post' : 'page';
  }

  protected add(): void {
    void this.router.navigate(['/admin', this.kind(), 'new']);
  }

  protected edit(): void {
    this.resolve((id) => void this.router.navigate(['/admin', this.kind(), id]));
  }

  protected remove(): void {
    if (!window.confirm(`Delete this ${this.noun}? It will no longer be shown.`)) {
      return;
    }

    this.resolve((id) =>
      this.api.remove(`/api/${this.kind()}/${encodeURIComponent(id)}`).subscribe({
        next: () => {
          this.deleted.emit();
          void this.router.navigate([this.kind() === 'posts' ? '/posts' : '/']);
        },
        error: (error) => window.alert(describeApiError(error, 'Could not delete.').join('\n')),
      }),
    );
  }

  private resolve(then: (id: string) => void): void {
    this.api.idBySlug(`/api/${this.kind()}`, this.slug()).subscribe({
      next: (found) => then(found.id),
      error: (error) => window.alert(describeApiError(error, `Could not find this ${this.noun} in the admin.`).join('\n')),
    });
  }
}
