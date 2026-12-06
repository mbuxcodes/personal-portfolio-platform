import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';
import { currentUserResponse } from '@/data-access/fixtures';
import { apiUrl, mockServer, recordRequests, startMockServer } from '@/data-access/mocks';
import { renderRoutes } from '@/test/render-routes';
import {
  CONFIRM_MISMATCH_MESSAGE,
  INCORRECT_MESSAGE,
  NEW_TOO_SHORT_MESSAGE,
  RATE_LIMITED_MESSAGE,
  UNCHANGED_MESSAGE,
  UNEXPECTED_MESSAGE,
} from '../lib/password-errors';
import { PASSWORD_CHANGED_MESSAGE } from './account-page';

startMockServer();

const CURRENT = 'the current password';
const NEXT = 'a brand new password';

async function openAccount() {
  const view = renderRoutes('/admin/account', { session: 'signed-in' });
  await screen.findByRole('heading', { level: 1, name: 'Account' });
  return view;
}

async function fill(current: string, next: string, again: string = next) {
  await userEvent.type(screen.getByLabelText(/^Current password/), current);
  await userEvent.type(screen.getByLabelText(/^New password/), next);
  await userEvent.type(screen.getByLabelText(/^Repeat the new password/), again);
}

function failWith(status: number, code: string, details: unknown[] = []) {
  mockServer.use(
    http.put(apiUrl('auth/password'), () =>
      HttpResponse.json(
        { error: { code, message: 'Server words', details, requestId: 'r' } },
        { status },
      ),
    ),
  );
}

const submit = () => userEvent.click(screen.getByRole('button', { name: 'Change password' }));

describe('account page', () => {
  it('shows who is signed in, labelled fields, and no accessibility violations', async () => {
    const { container } = await openAccount();

    expect(await screen.findByText(`Signed in as ${currentUserResponse.data.email}`)).toBeVisible();
    for (const label of [/^Current password/, /^New password/, /^Repeat the new password/]) {
      expect(screen.getByLabelText(label)).toHaveAttribute('type', 'password');
    }
    expect(screen.getByLabelText(/^New password/)).toHaveAttribute('autocomplete', 'new-password');
    expect((await axe(container)).violations).toEqual([]);
  });

  it('checks the form before sending, focuses the first problem, and sends nothing', async () => {
    const calls = recordRequests();
    const { container } = await openAccount();

    await submit();

    expect(screen.getByLabelText(/^Current password/)).toBeInvalid();
    expect(screen.getByLabelText(/^New password/)).toBeInvalid();
    expect(screen.getByLabelText(/^Current password/)).toHaveFocus();
    expect(calls.count('PUT', 'auth/password')).toBe(0);
    expect((await axe(container)).violations).toEqual([]);
  });

  it('refuses a short new password and a repeat that differs', async () => {
    await openAccount();
    await fill(CURRENT, 'short', 'different');

    await submit();

    expect(screen.getByLabelText(/^New password/)).toHaveAccessibleDescription(
      expect.stringContaining(NEW_TOO_SHORT_MESSAGE),
    );
    expect(screen.getByLabelText(/^Repeat the new password/)).toHaveAccessibleDescription(
      expect.stringContaining(CONFIRM_MISMATCH_MESSAGE),
    );
    expect(screen.getByLabelText(/^New password/)).toHaveFocus();
  });

  it('changes the password, confirms it, empties the fields and moves focus to the confirmation', async () => {
    let body: unknown;
    mockServer.use(
      http.put(apiUrl('auth/password'), async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { container, store } = await openAccount();
    await fill(CURRENT, NEXT);

    await submit();

    const status = await screen.findByText(PASSWORD_CHANGED_MESSAGE);
    await waitFor(() => expect(status.closest('[role="status"]')).toHaveFocus());
    expect(body).toEqual({ currentPassword: CURRENT, newPassword: NEXT });
    expect(screen.getByLabelText(/^Current password/)).toHaveValue('');
    expect(screen.getByLabelText(/^New password/)).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Change password' })).toBeEnabled();
    expect(store.getState().session.status).toBe('signed-in');
    expect((await axe(container)).violations).toEqual([]);
  });

  it('disables the form while changing, and sends one request however often it is pressed', async () => {
    const calls = recordRequests();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockServer.use(
      http.put(apiUrl('auth/password'), async () => {
        await gate;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await openAccount();
    await fill(CURRENT, NEXT);

    await submit();
    const button = await screen.findByRole('button', { name: 'Changing password…' });
    expect(button).toBeDisabled();
    await userEvent.click(button);
    release();

    await screen.findByText(PASSWORD_CHANGED_MESSAGE);
    expect(calls.count('PUT', 'auth/password')).toBe(1);
  });

  it('puts an incorrect current password at its field, in the client words, with focus', async () => {
    failWith(422, 'VALIDATION_FAILED', [
      { field: 'currentPassword', code: 'INCORRECT', message: 'Server words' },
    ]);
    const { container } = await openAccount();
    await fill(CURRENT, NEXT);

    await submit();

    await waitFor(() =>
      expect(screen.getByLabelText(/^Current password/)).toHaveAccessibleDescription(
        expect.stringContaining(INCORRECT_MESSAGE),
      ),
    );
    expect(screen.getByLabelText(/^Current password/)).toHaveFocus();
    expect(screen.queryByText('Server words')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^New password/)).toHaveValue(NEXT);
    expect((await axe(container)).violations).toEqual([]);
  });

  it('puts a weak new password at its field', async () => {
    failWith(422, 'VALIDATION_FAILED', [
      { field: 'newPassword', code: 'PASSWORD_TOO_WEAK', message: 'x' },
    ]);
    await openAccount();
    await fill(CURRENT, NEXT);

    await submit();

    await waitFor(() =>
      expect(screen.getByLabelText(/^New password/)).toHaveAccessibleDescription(
        expect.stringContaining(NEW_TOO_SHORT_MESSAGE),
      ),
    );
    expect(screen.getByLabelText(/^New password/)).toHaveFocus();
  });

  it('says the new password must differ from the current one', async () => {
    failWith(422, 'VALIDATION_FAILED', [
      { field: 'newPassword', code: 'PASSWORD_UNCHANGED', message: 'x' },
    ]);
    await openAccount();
    await fill(NEXT, NEXT);

    await submit();

    await waitFor(() =>
      expect(screen.getByLabelText(/^New password/)).toHaveAccessibleDescription(
        expect.stringContaining(UNCHANGED_MESSAGE),
      ),
    );
  });

  it('shows problems with both fields at once', async () => {
    failWith(422, 'VALIDATION_FAILED', [
      { field: 'currentPassword', code: 'INCORRECT', message: 'x' },
      { field: 'newPassword', code: 'PASSWORD_TOO_WEAK', message: 'x' },
    ]);
    await openAccount();
    await fill(CURRENT, NEXT);

    await submit();

    await waitFor(() => expect(screen.getByLabelText(/^Current password/)).toBeInvalid());
    expect(screen.getByLabelText(/^New password/)).toBeInvalid();
  });

  it('explains a rate limit in an alert that takes focus', async () => {
    failWith(429, 'TOO_MANY_REQUESTS');
    await openAccount();
    await fill(CURRENT, NEXT);

    await submit();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(RATE_LIMITED_MESSAGE);
    await waitFor(() => expect(alert).toHaveFocus());
  });

  it('never shows what the server wrote for a fault', async () => {
    failWith(500, 'INTERNAL_ERROR');
    await openAccount();
    await fill(CURRENT, NEXT);

    await submit();

    expect(await screen.findByRole('alert')).toHaveTextContent(UNEXPECTED_MESSAGE);
    expect(screen.queryByText('Server words')).not.toBeInTheDocument();
  });

  it('names a network failure in plain words', async () => {
    mockServer.use(http.put(apiUrl('auth/password'), () => HttpResponse.error()));
    await openAccount();
    await fill(CURRENT, NEXT);

    await submit();

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not reach the server/);
  });

  it('leaves the message to the guard when the session has ended, and ends up at sign-in', async () => {
    mockServer.use(
      http.put(apiUrl('auth/password'), () =>
        HttpResponse.json(
          { error: { code: 'SESSION_EXPIRED', message: 'x', requestId: 'r' } },
          { status: 401 },
        ),
      ),
      http.post(apiUrl('auth/refresh'), () =>
        HttpResponse.json(
          { error: { code: 'SESSION_EXPIRED', message: 'x', requestId: 'r' } },
          { status: 401 },
        ),
      ),
    );
    const { router, store } = await openAccount();
    await fill(CURRENT, NEXT);

    await submit();

    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/sign-in'));
    expect(store.getState().session).toEqual({ status: 'signed-out', endedBy: 'server' });
  });

  it('never keeps a password in the store, before or after the request', async () => {
    const { store } = await openAccount();
    await fill(CURRENT, NEXT);

    await submit();
    await screen.findByText(PASSWORD_CHANGED_MESSAGE);

    const state = JSON.stringify(store.getState());
    expect(state).not.toContain(CURRENT);
    expect(state).not.toContain(NEXT);
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(NEXT);
  });
});
