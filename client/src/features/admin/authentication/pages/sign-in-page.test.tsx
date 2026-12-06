import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';
import {
  invalidCredentialsError,
  loginInput,
  loginResponse,
  signInBlockedError,
  validationFailedError,
} from '@/data-access/fixtures';
import { apiUrl, mockServer, recordRequests, startMockServer } from '@/data-access/mocks';
import { editSnapshotSaved, sessionEnded } from '@/state';
import { renderRoutes } from '@/test/render-routes';
import {
  BLOCKED_MESSAGE,
  CHANGES_KEPT_MESSAGE,
  SESSION_ENDED_MESSAGE,
  UNBLOCKED_MESSAGE,
} from './sign-in-page';
import { INVALID_CREDENTIALS_MESSAGE, RATE_LIMITED_MESSAGE } from '../lib/sign-in-errors';

startMockServer();

const PASSWORD = 'a very private password';

async function openSignIn(options: Parameters<typeof renderRoutes>[1] = {}) {
  const view = renderRoutes('/admin/sign-in', { session: 'signed-out', ...options });
  await screen.findByRole('heading', { level: 1, name: 'Sign in' });
  return view;
}

async function fillAndSubmit(email: string = loginInput.email, password: string = PASSWORD) {
  await userEvent.type(screen.getByLabelText(/^Email/), email);
  await userEvent.type(screen.getByLabelText(/^Password/), password);
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('sign-in page', () => {
  it('has labelled fields, a submit button, and no accessibility violations', async () => {
    const { container } = await openSignIn();

    expect(screen.getByLabelText(/^Email/)).toHaveAttribute('type', 'email');
    expect(screen.getByLabelText(/^Password/)).toHaveAttribute('type', 'password');
    expect(screen.getByLabelText(/^Password/)).toHaveAttribute('autocomplete', 'current-password');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
    expect((await axe(container)).violations).toEqual([]);
  });

  it('is reached by keyboard alone: Tab through the fields, Enter submits', async () => {
    const calls = recordRequests();
    await openSignIn();
    await userEvent.type(screen.getByLabelText(/^Email/), loginInput.email);
    await userEvent.tab();
    expect(screen.getByLabelText(/^Password/)).toHaveFocus();

    await userEvent.keyboard(`${PASSWORD}{Enter}`);

    await waitFor(() => expect(calls.count('POST', 'auth/login')).toBe(1));
  });

  it('refuses an empty form without a request, names each problem, and focuses the first', async () => {
    const calls = recordRequests();
    const { container } = await openSignIn();

    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(screen.getByLabelText(/^Email/)).toHaveAccessibleDescription(/valid email address/);
    expect(screen.getByLabelText(/^Email/)).toBeInvalid();
    expect(screen.getByLabelText(/^Password/)).toHaveAccessibleDescription(/Enter your password/);
    expect(screen.getByLabelText(/^Email/)).toHaveFocus();
    expect(calls.count('POST', 'auth/login')).toBe(0);
    expect((await axe(container)).violations).toEqual([]);
  });

  it('focuses the password field when only the password is missing', async () => {
    await openSignIn();
    await userEvent.type(screen.getByLabelText(/^Email/), loginInput.email);

    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(screen.getByLabelText(/^Password/)).toHaveFocus();
  });

  it('signs in, sends the Admin to the Dashboard, and records a session', async () => {
    const { router, store } = await openSignIn();

    await fillAndSubmit();

    await waitFor(() => expect(router.state.location.pathname).toBe('/admin'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    expect(store.getState().session).toEqual({ status: 'signed-in', endedBy: null });
  });

  it('sends the request the contract describes, with the email trimmed', async () => {
    let body: unknown;
    mockServer.use(
      http.post(apiUrl('auth/login'), async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(loginResponse);
      }),
    );
    await openSignIn();

    await userEvent.type(screen.getByLabelText(/^Email/), `  ${loginInput.email}  `);
    await userEvent.type(screen.getByLabelText(/^Password/), PASSWORD);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(body).toEqual({ email: loginInput.email, password: PASSWORD }));
  });

  it('returns to the page that was asked for', async () => {
    const { router } = await openSignIn({ state: { from: '/admin/skills?page=2' } });

    await fillAndSubmit();

    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/skills'));
    expect(router.state.location.search).toBe('?page=2');
  });

  it('ignores an address that is not an admin page of this site', async () => {
    const { router } = await openSignIn({ state: { from: 'https://evil.example/admin' } });

    await fillAndSubmit();

    await waitFor(() => expect(router.state.location.pathname).toBe('/admin'));
  });

  it('sends a signed-in Admin who opens the page straight on', async () => {
    const { router } = renderRoutes('/admin/sign-in', { session: 'signed-in' });

    await waitFor(() => expect(router.state.location.pathname).toBe('/admin'));
  });

  it('disables the form while signing in, and refuses a second submit', async () => {
    const calls = recordRequests();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockServer.use(
      http.post(apiUrl('auth/login'), async () => {
        await gate;
        return HttpResponse.json(loginResponse);
      }),
    );
    await openSignIn();
    await userEvent.type(screen.getByLabelText(/^Email/), loginInput.email);
    await userEvent.type(screen.getByLabelText(/^Password/), `${PASSWORD}{Enter}`);

    const button = await screen.findByRole('button', { name: 'Signing in…' });
    expect(button).toBeDisabled();
    expect(screen.getByLabelText(/^Email/)).toHaveAttribute('readonly');
    await userEvent.keyboard('{Enter}');
    await userEvent.click(button);
    release();

    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
    expect(calls.count('POST', 'auth/login')).toBe(1);
  });

  it('says one thing for any wrong credential, announces it, moves focus to it, and clears the password', async () => {
    mockServer.use(
      http.post(apiUrl('auth/login'), () =>
        HttpResponse.json(invalidCredentialsError, { status: 401 }),
      ),
    );
    const { container } = await openSignIn();

    await fillAndSubmit();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(INVALID_CREDENTIALS_MESSAGE);
    expect(alert).toHaveFocus();
    expect(screen.getByLabelText(/^Password/)).toHaveValue('');
    expect(screen.getByLabelText(/^Email/)).toHaveValue(loginInput.email);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
    expect((await axe(container)).violations).toEqual([]);
  });

  it('shows the blocked state with the time left, and disables sign-in until it ends', async () => {
    mockServer.use(
      http.post(apiUrl('auth/login'), () =>
        HttpResponse.json(
          { error: { ...signInBlockedError.error, retryAfterSeconds: 2 } },
          { status: 429 },
        ),
      ),
    );
    const { container } = await openSignIn();

    await fillAndSubmit();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(BLOCKED_MESSAGE);
    expect(alert).toHaveTextContent('about 1 minute');
    expect(alert).toHaveFocus();
    expect(screen.getByText(/Time left/)).toHaveTextContent(/0:0[12]/);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
    expect((await axe(container)).violations).toEqual([]);

    expect(await screen.findByText(UNBLOCKED_MESSAGE, {}, { timeout: 4000 })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
    expect(screen.queryByText(/Time left/)).not.toBeInTheDocument();
  });

  it('uses minutes in the blocked message when the wait is long', async () => {
    mockServer.use(
      http.post(apiUrl('auth/login'), () => HttpResponse.json(signInBlockedError, { status: 429 })),
    );
    await openSignIn();

    await fillAndSubmit();

    expect(await screen.findByRole('alert')).toHaveTextContent('about 15 minutes');
    expect(screen.getByText(/Time left/)).toHaveTextContent('15:00');
  });

  it('still blocks when the server gave no wait, without inventing a time', async () => {
    mockServer.use(
      http.post(apiUrl('auth/login'), () =>
        HttpResponse.json(
          { error: { code: 'SIGN_IN_TEMPORARILY_BLOCKED', message: 'x', requestId: 'r' } },
          { status: 429 },
        ),
      ),
    );
    await openSignIn();

    await fillAndSubmit();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      `${BLOCKED_MESSAGE} Try again later.`,
    );
    expect(screen.queryByText(/Time left/)).not.toBeInTheDocument();
  });

  it('explains a request rate limit differently from a block', async () => {
    mockServer.use(
      http.post(apiUrl('auth/login'), () =>
        HttpResponse.json(
          { error: { code: 'TOO_MANY_REQUESTS', message: 'x', requestId: 'r' } },
          { status: 429 },
        ),
      ),
    );
    await openSignIn();

    await fillAndSubmit();

    expect(await screen.findByRole('alert')).toHaveTextContent(RATE_LIMITED_MESSAGE);
  });

  it('puts a field problem from the server at its field, and focuses it', async () => {
    mockServer.use(
      http.post(apiUrl('auth/login'), () =>
        HttpResponse.json(
          {
            error: {
              ...validationFailedError.error,
              details: [{ field: 'email', code: 'INVALID_FORMAT', message: 'Server words' }],
            },
          },
          { status: 422 },
        ),
      ),
    );
    await openSignIn();

    await fillAndSubmit();

    await waitFor(() => expect(screen.getByLabelText(/^Email/)).toBeInvalid());
    expect(screen.getByLabelText(/^Email/)).toHaveFocus();
    expect(screen.queryByText('Server words')).not.toBeInTheDocument();
  });

  it('says it could not reach the server, in plain words, when the network fails', async () => {
    mockServer.use(http.post(apiUrl('auth/login'), () => HttpResponse.error()));
    await openSignIn();

    await fillAndSubmit();

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not reach the server/);
    expect(screen.queryByText(/Failed to fetch/)).not.toBeInTheDocument();
  });

  it('tells the Admin the session ended, once the server ended it, and not after a sign-out', async () => {
    const { store, unmount } = await openSignIn();
    act(() => {
      store.dispatch(sessionEnded());
    });

    expect(await screen.findByText(SESSION_ENDED_MESSAGE, { exact: false })).toBeVisible();
    unmount();

    await openSignIn();
    expect(screen.queryByText(SESSION_ENDED_MESSAGE, { exact: false })).not.toBeInTheDocument();
  });

  it('adds that unsaved changes will be restored only when they belong to the page returned to', async () => {
    const { store } = await openSignIn({ state: { from: '/admin/articles' } });
    act(() => {
      store.dispatch(sessionEnded());
      store.dispatch(editSnapshotSaved({ path: '/admin/articles', values: { title: 'x' } }));
    });

    expect(await screen.findByText(CHANGES_KEPT_MESSAGE, { exact: false })).toBeVisible();

    act(() => {
      store.dispatch(editSnapshotSaved({ path: '/admin/projects', values: { title: 'x' } }));
    });
    await waitFor(() =>
      expect(screen.queryByText(CHANGES_KEPT_MESSAGE, { exact: false })).not.toBeInTheDocument(),
    );
  });

  it('shows the session-ended message with no accessibility violations', async () => {
    const { store, container } = await openSignIn();
    act(() => {
      store.dispatch(sessionEnded());
    });
    await screen.findByText(SESSION_ENDED_MESSAGE, { exact: false });

    expect((await axe(container)).violations).toEqual([]);
  });

  it('never keeps the password: not in the store after success, not after failure, not in storage', async () => {
    const { store } = await openSignIn();
    mockServer.use(
      http.post(apiUrl('auth/login'), () =>
        HttpResponse.json(invalidCredentialsError, { status: 401 }),
      ),
    );
    await fillAndSubmit();
    await screen.findByRole('alert');
    expect(JSON.stringify(store.getState())).not.toContain(PASSWORD);

    mockServer.resetHandlers();
    await userEvent.type(screen.getByLabelText(/^Password/), PASSWORD);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });

    expect(JSON.stringify(store.getState())).not.toContain(PASSWORD);
    expect(JSON.stringify({ ...localStorage })).not.toContain(PASSWORD);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(PASSWORD);
  });

  it('never holds the password in the store, not even while the request is in flight', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockServer.use(
      http.post(apiUrl('auth/login'), async () => {
        await gate;
        return HttpResponse.json(loginResponse);
      }),
    );
    const { store } = await openSignIn();
    await userEvent.type(screen.getByLabelText(/^Email/), loginInput.email);
    await userEvent.type(screen.getByLabelText(/^Password/), `${PASSWORD}{Enter}`);
    await screen.findByRole('button', { name: 'Signing in…' });
    expect(JSON.stringify(store.getState())).not.toContain(PASSWORD);
    release();
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });

    expect(JSON.stringify(store.getState())).not.toContain(PASSWORD);
  });

  it('clears what the earlier session could see from the cache when the page opens', async () => {
    const { store } = await openSignIn();

    expect(Object.keys(store.getState().api.queries)).toEqual([]);
    expect(Object.keys(store.getState().api.mutations)).toEqual([]);
  });
});
