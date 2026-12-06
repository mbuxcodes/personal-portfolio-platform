import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';
import { apiUrl, mockServer, recordRequests, startMockServer } from '@/data-access/mocks';
import { adminRoutes } from '@/routing/admin-routes';
import { sessionEnded } from '@/state';
import { renderRoutes } from '@/test/render-routes';

startMockServer();

const routes = [...adminRoutes, { path: '/probe', element: <p>Elsewhere</p> }];

describe('AdminGuard', () => {
  it('shows a guarded page, in the admin layout, to a signed-in Admin', async () => {
    renderRoutes('/admin/projects', { routes, session: 'signed-in' });

    expect(await screen.findByRole('heading', { level: 1, name: 'Manage projects' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
  });

  it('sends a visitor without a session to sign-in, and shows no admin page or control', async () => {
    const { router } = renderRoutes('/admin/projects', { routes, session: 'signed-out' });

    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    expect(router.state.location.pathname).toBe('/admin/sign-in');
    expect(router.state.location.state).toEqual({ from: '/admin/projects' });
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Manage projects' })).not.toBeInTheDocument();
  });

  it.each([
    '/admin',
    '/admin/projects',
    '/admin/skills',
    '/admin/experience',
    '/admin/education',
    '/admin/certifications',
    '/admin/articles',
    '/admin/messages',
    '/admin/settings',
    '/admin/account',
  ])('guards %s: no session, no page', async (path) => {
    const { router } = renderRoutes(path, { routes, session: 'signed-out' });

    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/sign-in'));
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
  });

  it('replaces the history entry, so Back does not return to a page that cannot be shown', async () => {
    const { router } = renderRoutes('/admin/skills', { routes, session: 'signed-out' });

    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    await router.navigate(-1).catch(() => undefined);

    expect(router.state.location.pathname).not.toBe('/admin/skills');
  });

  it('sends the Admin to sign-in at once when the session ends while a page is open', async () => {
    const { router, store } = renderRoutes('/admin/skills', { routes, session: 'signed-in' });
    await screen.findByRole('heading', { level: 1, name: 'Manage skills' });

    store.dispatch(sessionEnded());

    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/sign-in'));
    expect(router.state.location.state).toEqual({ from: '/admin/skills' });
  });

  it('signs out through the layout and leaves for sign-in with no page to return to', async () => {
    const calls = recordRequests();
    const { router, store } = renderRoutes('/admin/account', { routes, session: 'signed-in' });
    await screen.findByRole('heading', { level: 1, name: 'Account' });

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/sign-in'));
    expect(router.state.location.state).toBeNull();
    expect(store.getState().session).toEqual({ status: 'signed-out', endedBy: 'admin' });
    expect(calls.count('POST', 'auth/refresh')).toBe(1);
    expect(calls.count('POST', 'auth/logout')).toBe(1);
  });

  it('stays signed in and says so when sign-out cannot reach the server', async () => {
    mockServer.use(http.post(apiUrl('auth/logout'), () => HttpResponse.error()));
    const { router, store } = renderRoutes('/admin/skills', { routes, session: 'signed-in' });
    await screen.findByRole('heading', { level: 1, name: 'Manage skills' });

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => expect(store.getState().notifications).toHaveLength(1));
    expect(store.getState().notifications[0]?.kind).toBe('error');
    expect(store.getState().session.status).toBe('signed-in');
    expect(router.state.location.pathname).toBe('/admin/skills');
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();
  });
});
