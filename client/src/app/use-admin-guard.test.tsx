import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Provider } from 'react-redux';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { useAdminGuard } from '@/routing/use-admin-guard';
import {
  createAppStore,
  sessionEnded,
  sessionNotFound,
  sessionSignedOut,
  sessionStarted,
  type AppStore,
} from '@/state';

function guardAt(address: string, prepare: (store: AppStore) => void) {
  const store = createAppStore();
  prepare(store);

  function Wrapper({ children }: { children: ReactNode }) {
    const router = createMemoryRouter([{ path: '*', element: children }], {
      initialEntries: [address],
    });

    return (
      <Provider store={store}>
        <RouterProvider router={router} />
      </Provider>
    );
  }

  return renderHook(() => useAdminGuard(), { wrapper: Wrapper }).result.current;
}

describe('useAdminGuard', () => {
  it('allows access only with a session', () => {
    expect(guardAt('/admin', (store) => store.dispatch(sessionStarted())).isAllowed).toBe(true);
  });

  it.each([
    ['not yet known', () => undefined],
    ['no session found', (store: AppStore) => store.dispatch(sessionNotFound())],
    ['ended by the server', (store: AppStore) => store.dispatch(sessionEnded())],
    ['signed out', (store: AppStore) => store.dispatch(sessionSignedOut())],
  ])('refuses access when the session is %s', (_name, prepare) => {
    expect(guardAt('/admin/projects', prepare).isAllowed).toBe(false);
  });

  it('sends a visitor to sign-in carrying the page asked for, with its query', () => {
    const guard = guardAt('/admin/projects?page=2', (store) => store.dispatch(sessionNotFound()));

    expect(guard.signIn).toEqual({
      to: '/admin/sign-in',
      state: { from: '/admin/projects?page=2' },
    });
  });

  it('carries the page when the server ended the session', () => {
    const guard = guardAt('/admin/articles', (store) => store.dispatch(sessionEnded()));

    expect(guard.signIn.state).toEqual({ from: '/admin/articles' });
  });

  it('carries no page after the Admin signed out on purpose', () => {
    const guard = guardAt('/admin/account', (store) => store.dispatch(sessionSignedOut()));

    expect(guard.signIn.state).toBeUndefined();
  });
});
