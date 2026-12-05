import { AdminShell, Profile } from '@adventures/admin';
import { authGuard } from '@adventures/core';
import { routes } from './app.routes';

/** Profile is reached from the admin menu, so it opens inside the admin frame and the menu stays; the address does not change. */
describe('the /profile address', () => {
  const route = routes.find((r) => r.path === 'profile')!;

  it('is for signed-in people and opens in the admin frame, whose menu is optional there', async () => {
    expect(route.canActivate).toContain(authGuard);
    expect(await route.loadComponent!()).toBe(AdminShell);
    expect(route.data?.['menuOptional']).toBe(true);
  });

  it('shows the profile screen inside the frame', async () => {
    const child = route.children?.find((r) => r.path === '');
    expect(await child?.loadComponent!()).toBe(Profile);
  });
});
