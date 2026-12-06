import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';
import { loginInput, loginResponse, currentUserResponse } from '@/data-access/fixtures';
import { apiUrl, mockServer, recordRequests, startMockServer } from '@/data-access/mocks';
import { createAppStore } from '@/state';
import { authApi } from './auth-api';

startMockServer();

describe('authentication endpoints', () => {
  it('has the five endpoints of API_DESIGN.md Section 5', () => {
    expect(Object.keys(authApi.endpoints).sort()).toEqual([
      'changePassword',
      'getCurrentUser',
      'renewSession',
      'signIn',
      'signOut',
    ]);
  });

  it('reads the current user from AUTH-04 as the item itself', async () => {
    const store = createAppStore();

    const result = await store.dispatch(authApi.endpoints.getCurrentUser.initiate());

    expect(result.data).toEqual(currentUserResponse.data);
  });

  it('signs in with AUTH-01 and answers the user, not the wrapper', async () => {
    const store = createAppStore();
    let seen: { method: string; body: unknown } | undefined;
    mockServer.use(
      http.post(apiUrl('auth/login'), async ({ request }) => {
        seen = { method: request.method, body: await request.json() };
        return HttpResponse.json(loginResponse);
      }),
    );

    const user = await store.dispatch(authApi.endpoints.signIn.initiate(loginInput)).unwrap();

    expect(user).toEqual(loginResponse.data.user);
    expect(seen).toEqual({ method: 'POST', body: loginInput });
  });

  it('renews with AUTH-02, signs out with AUTH-03, and changes the password with AUTH-05', async () => {
    const calls = recordRequests();
    const store = createAppStore();
    let passwordBody: unknown;
    mockServer.use(
      http.put(apiUrl('auth/password'), async ({ request }) => {
        passwordBody = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );

    await store.dispatch(authApi.endpoints.renewSession.initiate()).unwrap();
    await store.dispatch(authApi.endpoints.signOut.initiate()).unwrap();
    await store
      .dispatch(
        authApi.endpoints.changePassword.initiate({ currentPassword: 'old', newPassword: 'new' }),
      )
      .unwrap();

    expect(calls.all().map((request) => `${request.method} ${request.path}`)).toEqual([
      'POST auth/refresh',
      'POST auth/logout',
      'PUT auth/password',
    ]);
    expect(passwordBody).toEqual({ currentPassword: 'old', newPassword: 'new' });
  });

  it('puts the password and the credentials nowhere in a URL', async () => {
    const calls = recordRequests();
    const store = createAppStore();

    await store.dispatch(authApi.endpoints.signIn.initiate(loginInput)).unwrap();

    expect(calls.all().every((request) => request.search === '')).toBe(true);
  });

  it('gives every failure as the one client error shape', async () => {
    const store = createAppStore();
    mockServer.use(http.get(apiUrl('auth/me'), () => HttpResponse.error()));

    const result = await store.dispatch(authApi.endpoints.getCurrentUser.initiate());

    expect(result.error).toMatchObject({ code: 'NETWORK_ERROR', requestId: null });
  });
});
