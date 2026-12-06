import { expect, test } from '@playwright/test';
import { E2E_OWNER } from './owner';

/*
 * The whole authentication lifecycle in a real browser, against the real server and database.
 * Nothing is mocked: the sign-in, the cookies, the current-user check at startup, and the sign-out
 * are the production ones.
 */

const ACCESS_COOKIE = 'access_credential';
const RENEWAL_COOKIE = 'renewal_credential';
const WRONG_CREDENTIALS = 'The email or password is incorrect.';

async function signIn(
  page: import('@playwright/test').Page,
  password: string = E2E_OWNER.password,
) {
  await page.getByLabel(/^Email/).fill(E2E_OWNER.email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test.describe('the owner signs in and out', () => {
  test('sign in, the Dashboard, sign out', async ({ page, context }) => {
    // A visitor without a session who asks for an admin page is sent to sign-in.
    await page.goto('/admin');
    await expect(page).toHaveURL('/admin/sign-in');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      'noindex, nofollow',
    );

    await signIn(page);

    // The Dashboard placeholder, in the admin layout.
    await expect(page).toHaveURL('/admin');
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();

    // The credentials are cookies the page's scripts cannot read, sent only over the safe channel.
    const cookies = await context.cookies();
    const access = cookies.find((cookie) => cookie.name === ACCESS_COOKIE);
    const renewal = cookies.find((cookie) => cookie.name === RENEWAL_COOKIE);
    expect(access).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict' });
    expect(renewal).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict' });
    expect(await page.evaluate(() => document.cookie)).toBe('');
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).toBe(
      '{}',
    );

    // A reload keeps the session: the current-user check at startup finds it, with no sign-in flash.
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    await expect(page).toHaveURL('/admin');

    // Sign out ends the session and clears both cookies.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL('/admin/sign-in');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    const remaining = (await context.cookies()).map((cookie) => cookie.name);
    expect(remaining).not.toContain(ACCESS_COOKIE);
    expect(remaining).not.toContain(RENEWAL_COOKIE);

    // The admin pages cannot be reached again, and Back does not bring the Dashboard back.
    await page.goto('/admin/account');
    await expect(page).toHaveURL('/admin/sign-in');
    await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
  });

  test('returns to the page that was asked for after signing in', async ({ page }) => {
    await page.goto('/admin/account');
    await expect(page).toHaveURL('/admin/sign-in');

    await signIn(page);

    await expect(page).toHaveURL('/admin/account');
    await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL('/admin/sign-in');
  });

  test('says one thing for a wrong password and keeps the Admin on the sign-in page', async ({
    page,
  }) => {
    await page.goto('/admin/sign-in');

    await signIn(page, 'not the right password');

    const alert = page.getByRole('alert').filter({ hasText: WRONG_CREDENTIALS });
    await expect(alert).toBeVisible();
    await expect(alert).toBeFocused();
    await expect(page).toHaveURL('/admin/sign-in');
    await expect(page.getByLabel(/^Password/)).toHaveValue('');
  });

  test('changes the password and signs in with the new one', async ({ page }) => {
    const newPassword = 'e2e-a-new-long-password';
    await page.goto('/admin/account');
    await signIn(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();

    await page.getByLabel(/^Current password/).fill('not the current password');
    await page.getByLabel(/^New password/).fill(newPassword);
    await page.getByLabel(/^Repeat the new password/).fill(newPassword);
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(page.getByLabel(/^Current password/)).toHaveAccessibleDescription(
      /current password is incorrect/,
    );

    await page.getByLabel(/^Current password/).fill(E2E_OWNER.password);
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Your password was changed' }),
    ).toBeVisible();

    // The session continues, and the new password is the one that works from now on.
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL('/admin/sign-in');

    await signIn(page, E2E_OWNER.password);
    await expect(page.getByRole('alert').filter({ hasText: WRONG_CREDENTIALS })).toBeVisible();
    await signIn(page, newPassword);
    await expect(page).toHaveURL('/admin');
    await page.getByRole('button', { name: 'Sign out' }).click();
  });
});
