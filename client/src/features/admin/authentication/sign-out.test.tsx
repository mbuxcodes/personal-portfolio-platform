import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';
import { apiUrl, mockServer, recordRequests, startMockServer } from '@/data-access/mocks';
import { renderRoutes } from '@/test/render-routes';
import { SIGN_OUT_FAILED_MESSAGE } from './hooks/use-sign-out';

startMockServer();

async function openDashboard() {
  const view = renderRoutes('/admin', { session: 'signed-in' });
  await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
  return view;
}

describe('sign out', () => {
  it('renews first, then signs out, in that order, and clears every answer the Admin could see', async () => {
    const calls = recordRequests();
    const { store, router } = await openDashboard();

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/sign-in'));
    const order = calls
      .all()
      .map((request) => `${request.method} ${request.path}`)
      .filter((request) => request.includes('auth/'));
    expect(order.slice(0, 2)).toEqual(['POST auth/refresh', 'POST auth/logout']);
    expect(store.getState().session).toEqual({ status: 'signed-out', endedBy: 'admin' });
    expect(Object.keys(store.getState().api.queries)).toEqual([]);
  });

  it('still signs out when the renewal is refused: the session was over, the cookies must go', async () => {
    mockServer.use(
      http.post(apiUrl('auth/refresh'), () =>
        HttpResponse.json(
          { error: { code: 'SESSION_EXPIRED', message: 'x', requestId: 'r' } },
          { status: 401 },
        ),
      ),
    );
    const calls = recordRequests();
    const { store } = await openDashboard();

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    expect(calls.count('POST', 'auth/logout')).toBe(1);
    expect(store.getState().session.endedBy).toBe('admin');
  });

  it('shows a loading label, disables the control, and sends one sign-out however often it is pressed', async () => {
    const calls = recordRequests();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockServer.use(
      http.post(apiUrl('auth/logout'), async () => {
        await gate;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await openDashboard();

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    const busy = await screen.findByRole('button', { name: 'Signing out…' });
    expect(busy).toBeDisabled();
    await userEvent.click(busy);
    await userEvent.click(busy);
    release();

    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    expect(calls.count('POST', 'auth/logout')).toBe(1);
    expect(calls.count('POST', 'auth/refresh')).toBe(1);
  });

  it('keeps the Admin signed in, says so, and allows another try when the request fails', async () => {
    mockServer.use(http.post(apiUrl('auth/logout'), () => HttpResponse.error()));
    const { store, router } = await openDashboard();

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() =>
      expect(store.getState().notifications.map((item) => item.message)).toEqual([
        SIGN_OUT_FAILED_MESSAGE,
      ]),
    );
    expect(store.getState().session.status).toBe('signed-in');
    expect(router.state.location.pathname).toBe('/admin');
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();

    mockServer.resetHandlers();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
  });

  it('leaves no stale signed-in state: the admin pages cannot be reached again afterward', async () => {
    const { router } = await openDashboard();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });

    await router.navigate('/admin/projects');

    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/sign-in'));
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
  });
});
