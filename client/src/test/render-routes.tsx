import { render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';
import { appRoutes } from '@/routing/app-routes';
import { createAppStore, sessionNotFound, sessionStarted, type AppStore } from '@/state';

export interface RenderRoutesOptions {
  routes?: RouteObject[];
  /**
   * Start with the session already known, as after the current-user call: `signed-in` has a
   * session, `signed-out` has none. Without it the application asks the (mock) server itself.
   */
  session?: 'signed-in' | 'signed-out';
  /** Use this store, so a test can read or change it. Each test makes its own by default. */
  store?: AppStore;
  /** Router state for the first entry, as the guard leaves it for the sign-in page. */
  state?: unknown;
}

/**
 * Renders the application's routes at an address, inside a real store. `session` starts the
 * session as known, which is what the admin pages need. The store is not shared with any other test.
 */
export function renderRoutes(path: string, options: RenderRoutesOptions = {}) {
  const store = options.store ?? createAppStore();
  if (options.session === 'signed-in') {
    store.dispatch(sessionStarted());
  } else if (options.session === 'signed-out') {
    store.dispatch(sessionNotFound());
  }

  const router = createMemoryRouter(options.routes ?? appRoutes, {
    initialEntries: [{ pathname: path, state: options.state }],
  });
  const view = render(
    <Provider store={store}>
      <RouterProvider router={router} />
    </Provider>,
  );

  return { router, store, ...view };
}
