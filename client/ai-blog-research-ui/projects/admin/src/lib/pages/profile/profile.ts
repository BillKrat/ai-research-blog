// Assessed 2026-10-24 17:37 CT (Claude): automated scan for secrets, injection and unsafe patterns - no finding in this file. See docs/artifacts/Claude-2026-10-24-security-practices-patterns-review.md (ai-research-blog).
import { Component, ElementRef, OnInit, effect, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { EntityForm, LabelPipe } from '@adventures/entity-ui';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { AuthService, EmailVerificationService, VerificationStatus, describeApiError, EntityDataModel, EntityFormModel, MyRight, ProfileService, bindSpinner } from '@adventures/core';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';
type DeleteState = 'idle' | 'deleting' | 'error';

/**
 * Hosts the reusable EntityForm for the current user's own profile - the Schema/Entity pair now
 * comes from the real, schema-driven Adventures.Entities.User engine (Adventures.Foundation),
 * not a hand-written field list, so First/Last/Phone/DOB show up here without any client change
 * when the backend schema grows. "Delete my account" exists specifically to demonstrate the
 * server's delete-own-account guard, which always rejects this exact call.
 */
import { PageHeader } from '../../components/page-header/page-header';

@Component({
  selector: 'adv-profile',
  imports: [PageHeader, ReactiveFormsModule, MatButtonModule, MatIconModule, MatTooltipModule, LabelPipe, MatFormFieldModule, MatInputModule, EntityForm],
  templateUrl: './profile.html',
  styleUrl: './profile.scss',
})
export class Profile implements OnInit {
  private readonly profileService = inject(ProfileService);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly verificationService = inject(EmailVerificationService);

  /** The saved address and whether it is confirmed (the address verification cycle). */
  protected readonly verification = signal<VerificationStatus | null>(null);
  protected readonly verifyState = signal<'idle' | 'sending' | 'sent' | 'error'>('idle');
  protected readonly verifyError = signal('');

  /** True right after signing in with a seeded or reset password: the caption above the password form says so. */
  protected readonly mustChangePassword = this.authService.mustChangePassword;

  protected readonly passwordForm = new FormGroup({
    current: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    next: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(12)] }),
    confirm: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });
  protected readonly passwordState = signal<SaveState>('idle');
  protected readonly passwordErrors = signal<string[]>([]);

  protected readonly model = signal<EntityFormModel | null>(null);
  protected readonly isLoading = signal(true);
  private readonly gears = bindSpinner(this.isLoading);
  protected readonly saveState = signal<SaveState>('idle');
  protected readonly deleteState = signal<DeleteState>('idle');

  /** What the server said went wrong, in its own words (the Bll writes the text), shown in a caption bar above Save. */
  protected readonly saveErrors = signal<string[]>([]);
  protected readonly deleteErrors = signal<string[]>([]);

  /** What this person may do, as the server resolves it from their roles. */
  protected readonly rights = signal<MyRight[]>([]);

  private readonly fragment = toSignal(inject(ActivatedRoute).fragment);
  private readonly passwordSection = viewChild<ElementRef<HTMLElement>>('passwordSection');

  constructor() {
    // "Change password" links to /profile#password; the form appears only once the profile has loaded
    effect(() => {
      const form = this.passwordSection()?.nativeElement;
      if (form && this.fragment() === 'password') {
        form.scrollIntoView?.({ block: 'start' });
      }
    });
  }

  ngOnInit(): void {
    this.loadVerification();
    this.profileService.getMyRights().subscribe({ next: (mine) => this.rights.set(mine.rights), error: () => this.rights.set([]) });
    this.profileService.getMyProfile().subscribe({
      next: (form) => {
        this.model.set(form);
        this.isLoading.set(false);
      },
      error: () => this.isLoading.set(false),
    });
  }

  onSave(values: Record<string, string | null>): void {
    const current = this.model();
    if (!current || this.saveState() === 'saving') {
      return;
    }

    this.saveState.set('saving');
    this.saveErrors.set([]);
    const request: EntityDataModel = { entityId: current.entity.entityId, values };
    this.profileService.updateMyProfile(request).subscribe({
      next: (form) => {
        this.model.set(form);
        this.saveState.set('saved');
        this.loadVerification();
      },
      error: (error) => {
        this.saveErrors.set(describeApiError(error, "Couldn't save your profile. Try again."));
        this.saveState.set('error');
      },
    });
  }

  private loadVerification(): void {
    this.verificationService.status().subscribe({ next: (status) => this.verification.set(status), error: () => this.verification.set(null) });
  }

  sendVerification(): void {
    if (this.verifyState() === 'sending') {
      return;
    }

    this.verifyState.set('sending');
    this.verificationService.request().subscribe({
      next: () => this.verifyState.set('sent'),
      error: (error) => {
        this.verifyError.set(describeApiError(error, "Couldn't send the mail. Try again.").join(' '));
        this.verifyState.set('error');
      },
    });
  }

  changePassword(): void {
    if (this.passwordForm.invalid || this.passwordState() === 'saving') {
      return;
    }

    const { current, next, confirm } = this.passwordForm.getRawValue();
    if (next !== confirm) {
      this.passwordErrors.set(['The new password and its confirmation are not the same.']);
      this.passwordState.set('error');
      return;
    }

    this.passwordState.set('saving');
    this.passwordErrors.set([]);
    this.authService.changePassword(current, next).subscribe({
      next: () => {
        this.passwordForm.reset();
        this.passwordState.set('saved');
        // A forced change (seeded or reset account) came here from another page: go back to it.
        const returnTo = this.authService.takeReturnUrl();
        if (returnTo) {
          void this.router.navigateByUrl(returnTo);
        }
      },
      error: (error) => {
        this.passwordErrors.set(describeApiError(error, "Couldn't change your password. Try again."));
        this.passwordState.set('error');
      },
    });
  }

  deleteMyAccount(): void {
    if (this.deleteState() === 'deleting') {
      return;
    }

    this.deleteState.set('deleting');
    this.deleteErrors.set([]);
    this.profileService.deleteMyAccount().subscribe({
      next: () => this.deleteState.set('idle'),
      error: (error) => {
        this.deleteErrors.set(describeApiError(error, "Couldn't delete your account."));
        this.deleteState.set('error');
      },
    });
  }
}
