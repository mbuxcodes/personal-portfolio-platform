import {
  baseApi,
  SESSION_RENEWAL_PATH,
  unwrapItem,
  type AuthUser,
  type ChangePasswordInput,
  type ItemResponse,
  type LoginInput,
  type LoginResult,
} from '@/data-access';

/**
 * The five authentication endpoints (API_DESIGN.md Section 5), added to the shared API like every
 * feature's endpoints (TD-049). Request and response shapes are the contract's.
 *
 * Credentials travel in cookies the server sets and the browser returns, never in a body or a
 * URL (Section 5), so nothing here reads, stores, or forwards one. The passwords in `LoginInput`
 * and `ChangePasswordInput` exist only for the length of the request: the hooks that call these
 * endpoints reset the request's state as soon as it settles, so no password stays in the store.
 */
export const authApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    /** AUTH-04: the signed-in Admin. The answer to "is there a session?". */
    getCurrentUser: builder.query<AuthUser, void>({
      query: () => 'auth/me',
      transformResponse: (response: ItemResponse<AuthUser>) => unwrapItem(response),
      providesTags: ['CurrentUser'],
    }),

    /** AUTH-01: sign in. Answers the Admin, and the server sets both credentials as cookies. */
    signIn: builder.mutation<AuthUser, LoginInput>({
      query: (body) => ({ url: 'auth/login', method: 'POST', body }),
      transformResponse: (response: ItemResponse<LoginResult>) => unwrapItem(response).user,
      invalidatesTags: ['CurrentUser'],
    }),

    /**
     * AUTH-02: renew the session. The base query already renews once, by itself, whenever a
     * request answers `SESSION_EXPIRED`. This endpoint is for the one caller that must renew on
     * purpose: sign-out (see `useSignOut`).
     */
    renewSession: builder.mutation<void, void>({
      query: () => ({ url: SESSION_RENEWAL_PATH, method: 'POST' }),
      // Renewal changes the credentials in the cookies and nothing the cache holds.
      invalidatesTags: [],
    }),

    /** AUTH-03: end the session. Always `204`, and the server clears both cookies. */
    signOut: builder.mutation<void, void>({
      query: () => ({ url: 'auth/logout', method: 'POST' }),
      invalidatesTags: ['CurrentUser'],
    }),

    /** AUTH-05: change the password. `204`, and the server sets new credentials for this session. */
    changePassword: builder.mutation<void, ChangePasswordInput>({
      query: (body) => ({ url: 'auth/password', method: 'PUT', body }),
      invalidatesTags: ['CurrentUser'],
    }),
  }),
});

export const {
  useChangePasswordMutation,
  useGetCurrentUserQuery,
  useRenewSessionMutation,
  useSignInMutation,
  useSignOutMutation,
} = authApi;
