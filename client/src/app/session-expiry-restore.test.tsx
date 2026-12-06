import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { baseApi } from '@/data-access';
import { sessionExpiredError } from '@/data-access/fixtures';
import { apiUrl, mockServer, recordRequests, startMockServer } from '@/data-access/mocks';
import {
  CHANGES_KEPT_MESSAGE,
  SESSION_ENDED_MESSAGE,
  SignInPage,
} from '@/features/admin/authentication';
import { AdminGuard } from '@/routing/admin-guard';
import { AdminSessionRoute } from '@/routing/admin-session-route';
import { SignInLayoutRoute } from '@/routing/layout-routes';
import {
  editSnapshotSaved,
  selectEditSnapshot,
  sessionSignedOut,
  unsavedChangesCleared,
  unsavedChangesMarked,
  useAppDispatch,
  useRestoredEdit,
  useSnapshotOnSessionExpiry,
} from '@/state';
import { renderRoutes } from '@/test/render-routes';

startMockServer();

/** A test-only save, so the form can meet a session that has ended, like any admin request. */
const testApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    saveDraft: builder.mutation<void, { title: string }>({
      query: (body) => ({ url: 'admin/test-drafts', method: 'POST', body }),
      invalidatesTags: [],
    }),
  }),
});

/** A form that holds work worth keeping, wired exactly as ADR-22 describes. */
function DraftForm({ name }: { name: string }) {
  const dispatch = useAppDispatch();
  const restored = useRestoredEdit();
  const [title, setTitle] = useState(typeof restored?.title === 'string' ? restored.title : '');
  const [body, setBody] = useState(typeof restored?.body === 'string' ? restored.body : '');
  const [save] = testApi.useSaveDraftMutation();
  useSnapshotOnSessionExpiry({ title, body });

  return (
    <>
      <h1>{name}</h1>
      <label>
        Title
        <input
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
            dispatch(unsavedChangesMarked());
          }}
        />
      </label>
      <label>
        Body
        <textarea
          value={body}
          onChange={(event) => {
            setBody(event.target.value);
            dispatch(unsavedChangesMarked());
          }}
        />
      </label>
      <button
        type="button"
        onClick={() => {
          void save({ title })
            .unwrap()
            .catch(() => undefined);
        }}
      >
        Save draft
      </button>
    </>
  );
}

const routes = [
  {
    path: '/admin',
    Component: AdminSessionRoute,
    children: [
      {
        path: 'sign-in',
        Component: SignInLayoutRoute,
        children: [{ index: true, Component: SignInPage }],
      },
      {
        Component: AdminGuard,
        children: [
          { index: true, element: <h1>Dashboard</h1> },
          { path: 'first-form', element: <DraftForm name="First form" /> },
          { path: 'second-form', element: <DraftForm name="Second form" /> },
        ],
      },
    ],
  },
];

/** From now on every admin request answers `SESSION_EXPIRED`, and so does the renewal. */
function endSessionOnServer() {
  const expired = () => HttpResponse.json(sessionExpiredError, { status: 401 });
  mockServer.use(
    http.post(apiUrl('admin/test-drafts'), expired),
    http.post(apiUrl('auth/refresh'), expired),
  );
}

async function editFirstForm() {
  const view = renderRoutes('/admin/first-form', { routes, session: 'signed-in' });
  await screen.findByRole('heading', { level: 1, name: 'First form' });
  await userEvent.type(screen.getByLabelText('Title'), 'A long draft title');
  await userEvent.type(screen.getByLabelText('Body'), 'Paragraph one of a long article');
  return view;
}

async function signInAgain() {
  await userEvent.type(screen.getByLabelText(/^Email/), 'owner@example.com');
  await userEvent.type(screen.getByLabelText(/^Password/), 'a very private password');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('session expiry during editing (FR-AUTH-006, ADR-22)', () => {
  it('tells the Admin, keeps the content in memory, signs in again, and restores it on the same page', async () => {
    const calls = recordRequests();
    const { router, store } = await editFirstForm();
    endSessionOnServer();

    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    // The session ended: the Admin is sent to sign-in and told why, and the page is remembered.
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    expect(router.state.location.pathname).toBe('/admin/sign-in');
    expect(router.state.location.state).toEqual({ from: '/admin/first-form' });
    expect(screen.getByText(SESSION_ENDED_MESSAGE, { exact: false })).toBeVisible();
    expect(screen.getByText(CHANGES_KEPT_MESSAGE, { exact: false })).toBeVisible();
    expect(calls.count('POST', 'auth/refresh')).toBe(1);

    // Kept in memory, for that page only.
    expect(selectEditSnapshot(store.getState())).toEqual({
      path: '/admin/first-form',
      values: { title: 'A long draft title', body: 'Paragraph one of a long article' },
    });

    mockServer.resetHandlers();
    await signInAgain();

    // Back on the same page, with what was typed, and the snapshot is gone.
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/first-form'));
    expect(await screen.findByLabelText('Title')).toHaveValue('A long draft title');
    expect(screen.getByLabelText('Body')).toHaveValue('Paragraph one of a long article');
    await waitFor(() => expect(selectEditSnapshot(store.getState())).toBeNull());
    expect(store.getState().unsavedChanges).toBe(true);
  });

  it('restores only once: leaving the page and coming back starts empty', async () => {
    const { router } = await editFirstForm();
    endSessionOnServer();
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    mockServer.resetHandlers();
    await signInAgain();
    expect(await screen.findByLabelText('Title')).toHaveValue('A long draft title');

    await act(() => router.navigate('/admin'));
    await act(() => router.navigate('/admin/first-form'));

    expect(await screen.findByLabelText('Title')).toHaveValue('');
    expect(screen.getByLabelText('Body')).toHaveValue('');
  });

  it('restores only to the page it came from, and clears it when the Admin lands elsewhere', async () => {
    const { router, store } = renderRoutes('/admin/sign-in', {
      routes,
      session: 'signed-out',
      state: { from: '/admin/second-form' },
    });
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    act(() => {
      store.dispatch(
        editSnapshotSaved({
          path: '/admin/first-form',
          values: { title: 'Meant for the first form' },
        }),
      );
    });

    await signInAgain();

    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/second-form'));
    expect(await screen.findByLabelText('Title')).toHaveValue('');
    expect(selectEditSnapshot(store.getState())).toBeNull();

    await act(() => router.navigate('/admin/first-form'));
    expect(await screen.findByLabelText('Title')).toHaveValue('');
  });

  it('clears the content when the Admin signs in to the Dashboard instead of the page', async () => {
    const { router, store } = await editFirstForm();
    endSessionOnServer();
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    await act(() => router.navigate('/admin/sign-in', { replace: true, state: null }));
    mockServer.resetHandlers();

    await signInAgain();

    await waitFor(() => expect(router.state.location.pathname).toBe('/admin'));
    expect(selectEditSnapshot(store.getState())).toBeNull();
  });

  it('keeps nothing for a form with no unsaved changes', async () => {
    const { store } = renderRoutes('/admin/first-form', { routes, session: 'signed-in' });
    await screen.findByRole('heading', { level: 1, name: 'First form' });
    endSessionOnServer();

    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });

    expect(selectEditSnapshot(store.getState())).toBeNull();
    expect(screen.queryByText(CHANGES_KEPT_MESSAGE, { exact: false })).not.toBeInTheDocument();
  });

  it('keeps nothing when the Admin signs out on purpose', async () => {
    const { store } = await editFirstForm();

    act(() => {
      store.dispatch(sessionSignedOut());
    });

    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    expect(selectEditSnapshot(store.getState())).toBeNull();
    expect(screen.queryByText(SESSION_ENDED_MESSAGE, { exact: false })).not.toBeInTheDocument();
  });

  it('keeps nothing when the renewal only fails to reach the server: the session may be alive', async () => {
    const { store, router } = await editFirstForm();
    mockServer.use(
      http.post(apiUrl('admin/test-drafts'), () =>
        HttpResponse.json(sessionExpiredError, { status: 401 }),
      ),
      http.post(apiUrl('auth/refresh'), () => HttpResponse.error()),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(store.getState().session.status).toBe('signed-in');
    expect(router.state.location.pathname).toBe('/admin/first-form');
    expect(screen.getByLabelText('Title')).toHaveValue('A long draft title');
  });

  it('never writes the content to browser storage or the address', async () => {
    const written: string[] = [];
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      written.push(`${key}=${value}`);
      setItem.call(this, key, value);
    };

    try {
      const { router } = await editFirstForm();
      endSessionOnServer();
      await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
      await screen.findByRole('heading', { level: 1, name: 'Sign in' });

      expect(written).toEqual([]);
      expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('long draft');
      expect(document.cookie).not.toContain('long draft');
      expect(`${router.state.location.pathname}${router.state.location.search}`).not.toContain(
        'draft',
      );
    } finally {
      Storage.prototype.setItem = setItem;
    }
  });

  it('saves the content again on a second expiry, replacing the first snapshot', async () => {
    const { store, router } = await editFirstForm();
    endSessionOnServer();
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    mockServer.resetHandlers();
    await signInAgain();
    await screen.findByLabelText('Title');
    await userEvent.type(screen.getByLabelText('Title'), ' and more');
    endSessionOnServer();

    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });

    expect(selectEditSnapshot(store.getState())?.values.title).toBe('A long draft title and more');
    expect(router.state.location.state).toEqual({ from: '/admin/first-form' });
  });

  it('does not keep unsaved content for a form that was saved (the flag is cleared)', async () => {
    const { store } = await editFirstForm();
    act(() => {
      store.dispatch(unsavedChangesCleared());
    });
    endSessionOnServer();

    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });

    expect(selectEditSnapshot(store.getState())).toBeNull();
  });
});
