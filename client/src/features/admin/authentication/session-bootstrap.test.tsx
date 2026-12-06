import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';
import {
  currentUserResponse,
  sessionExpiredError,
  unauthenticatedError,
} from '@/data-access/fixtures';
import { apiUrl, mockServer, recordRequests, startMockServer } from '@/data-access/mocks';
import { renderRoutes } from '@/test/render-routes';
import { SESSION_CHECK_LABEL } from './components/session-gate';

startMockServer();

function answerMe(respond: () => Response | Promise<Response>) {
  mockServer.use(http.get(apiUrl('auth/me'), respond));
}

describe('session bootstrap', () => {
  it('shows only a loading message, and no admin page or sign-in form, until the answer arrives', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    answerMe(async () => {
      await gate;
      return HttpResponse.json(currentUserResponse);
    });

    const { store } = renderRoutes('/admin/projects');

    expect(await screen.findByText(SESSION_CHECK_LABEL)).toBeVisible();
    expect(store.getState().session.status).toBe('unknown');
    expect(screen.queryByRole('heading', { name: 'Manage projects' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sign in' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();

    release();

    expect(await screen.findByRole('heading', { level: 1, name: 'Manage projects' })).toBeVisible();
    expect(store.getState().session).toEqual({ status: 'signed-in', endedBy: null });
  });

  it('never shows the sign-in form to an Admin who has a session', async () => {
    const { router } = renderRoutes('/admin/sign-in');

    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });

    expect(router.state.location.pathname).toBe('/admin');
    expect(screen.queryByRole('heading', { name: 'Sign in' })).not.toBeInTheDocument();
  });

  it('sends a visitor with no credentials to sign-in, quietly, without a message', async () => {
    answerMe(() => HttpResponse.json(unauthenticatedError, { status: 401 }));

    const { router, store } = renderRoutes('/admin/skills');

    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    expect(router.state.location.state).toEqual({ from: '/admin/skills' });
    expect(store.getState().session).toEqual({ status: 'signed-out', endedBy: null });
    expect(screen.queryByText(/session has ended/i)).not.toBeInTheDocument();
  });

  it('renews once when the session has expired, and then shows the page', async () => {
    const calls = recordRequests();
    let answers = 0;
    answerMe(() =>
      ++answers === 1
        ? HttpResponse.json(sessionExpiredError, { status: 401 })
        : HttpResponse.json(currentUserResponse),
    );

    renderRoutes('/admin/skills');

    expect(await screen.findByRole('heading', { level: 1, name: 'Manage skills' })).toBeVisible();
    expect(calls.count('POST', 'auth/refresh')).toBe(1);
    expect(calls.count('GET', 'auth/me')).toBe(2);
  });

  it('tells the Admin the session ended when it cannot be renewed', async () => {
    answerMe(() => HttpResponse.json(sessionExpiredError, { status: 401 }));
    mockServer.use(
      http.post(apiUrl('auth/refresh'), () =>
        HttpResponse.json(sessionExpiredError, { status: 401 }),
      ),
    );

    const { store } = renderRoutes('/admin/skills');

    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    expect(store.getState().session).toEqual({ status: 'signed-out', endedBy: 'server' });
    expect(screen.getByText(/Your session has ended/)).toBeVisible();
  });

  it('never asks for the session on the public site', async () => {
    const calls = recordRequests();
    renderRoutes('/about');
    await screen.findByRole('heading', { level: 1, name: 'About' });

    expect(calls.count('GET', 'auth/me')).toBe(0);
  });

  it('keeps the status unknown when the check cannot reach the server, and offers a retry', async () => {
    answerMe(() => HttpResponse.error());
    const { store, container } = renderRoutes('/admin');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('We could not check your session');
    expect(store.getState().session.status).toBe('unknown');
    expect(screen.queryByRole('heading', { name: 'Sign in' })).not.toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);

    mockServer.resetHandlers();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    expect(store.getState().session.status).toBe('signed-in');
  });

  it('does not ask again once the status is known', async () => {
    const calls = recordRequests();
    const { router } = renderRoutes('/admin/skills');
    await screen.findByRole('heading', { level: 1, name: 'Manage skills' });

    await router.navigate('/admin/projects');
    await screen.findByRole('heading', { level: 1, name: 'Manage projects' });
    await router.navigate('/admin/account');
    await screen.findByRole('heading', { level: 1, name: 'Account' });

    // The bootstrap once, and the account page's own read of the current user.
    await waitFor(() => expect(calls.count('GET', 'auth/me')).toBe(2));
  });

  it('does not start the check again after sign-out empties the cache', async () => {
    const calls = recordRequests();
    renderRoutes('/admin/skills');
    await screen.findByRole('heading', { level: 1, name: 'Manage skills' });

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(calls.count('GET', 'auth/me')).toBe(1);
  });
});
