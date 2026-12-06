import { useRef, useState } from 'react';
import { baseApi } from '@/data-access';
import { notificationAdded, sessionSignedOut, useAppDispatch } from '@/state';
import { useRenewSessionMutation, useSignOutMutation } from '../api/auth-api';

export const SIGN_OUT_FAILED_MESSAGE =
  'We could not sign you out. Check your connection and try again.';

export interface SignOut {
  /** Signs out. A second call while one is running does nothing. */
  signOut: () => Promise<void>;
  isSigningOut: boolean;
}

/**
 * Signs the Admin out (AUTH-03, FR-AUTH-007).
 *
 * 1. The session is renewed first. AUTH-03 always answers `204` and clears the cookies, but it ends
 *    the session on the server only when the request proves one with a valid access credential
 *    (API_DESIGN.md Section 5.1). The access credential lasts minutes, and the renewal credential
 *    is sent to the renewal address only, so a client whose access credential has ended renews
 *    first. The renewal's own answer does not matter here: a refused renewal means the session is
 *    already over, and sign-out still clears the cookies.
 * 2. The sign-out request is sent. If it FAILS (no network), the Admin stays signed in and is told,
 *    because the session is still alive on the server and looking signed out would be false.
 * 3. On success the store is told, and every cached answer is dropped, so nothing the Admin could
 *    see is left behind for the next person at this screen. The guard then sends the visitor to
 *    sign-in.
 *
 * Repeated clicks are ignored while a sign-out runs, by a ref (immediate) and by the disabled
 * button that `isSigningOut` drives.
 */
export function useSignOut(): SignOut {
  const dispatch = useAppDispatch();
  const [renewSession, renewal] = useRenewSessionMutation();
  const [endSession, ending] = useSignOutMutation();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const isRunning = useRef(false);

  async function signOut() {
    if (isRunning.current) {
      return;
    }
    isRunning.current = true;
    setIsSigningOut(true);

    try {
      await renewSession()
        .unwrap()
        .catch(() => undefined);
      await endSession().unwrap();
      dispatch(sessionSignedOut());
      dispatch(baseApi.util.resetApiState());
    } catch {
      dispatch(notificationAdded('error', SIGN_OUT_FAILED_MESSAGE));
    } finally {
      renewal.reset();
      ending.reset();
      isRunning.current = false;
      setIsSigningOut(false);
    }
  }

  return { signOut, isSigningOut };
}
