import { useEffect, useRef, useState } from 'react';
import { normalizeError } from '@/data-access';
import {
  selectSessionStatus,
  sessionNotFound,
  sessionStarted,
  useAppDispatch,
  useAppSelector,
  type SessionStatus,
} from '@/state';
import { authApi } from '../api/auth-api';

export interface SessionBootstrap {
  /** `unknown` until the current-user call has answered. */
  status: SessionStatus;
  /** True when the call failed for a reason that says nothing about the session (no network). */
  hasFailed: boolean;
  /** Asks again after a failure. */
  retry: () => void;
}

/**
 * Finds out whether the Admin has a session, once, when the admin area is first opened
 * (AUTH-04, ARCHITECTURE_DESIGN.md Section 6.4). Until the answer arrives the status is `unknown`
 * and nothing admin is shown, so a signed-in Admin is never sent to the sign-in page by mistake
 * and a visitor never sees a protected page flash by.
 *
 * What each answer means:
 *
 * - `200`: a session. The status becomes `signed-in`.
 * - `UNAUTHENTICATED`: no credentials at all. The status becomes `signed-out`, quietly.
 * - `SESSION_EXPIRED`: the base query has already renewed once and, because the renewal was
 *   refused, told the store the session ended. Nothing more to do here.
 * - Anything else (no network, a server fault): says nothing about the session, so the status
 *   stays `unknown` and the caller offers a retry. Signing the Admin out for a flaky connection
 *   would lose their place for no reason.
 *
 * The call is made without a subscription: nothing needs to keep its answer, and a later reset of
 * the cache (at sign-out) must not start the call again.
 */
export function useSessionBootstrap(): SessionBootstrap {
  const dispatch = useAppDispatch();
  const status = useAppSelector(selectSessionStatus);
  const [attempt, setAttempt] = useState(0);
  const [failedAttempt, setFailedAttempt] = useState<number | null>(null);
  const startedAttempt = useRef<number | null>(null);

  useEffect(() => {
    // One request per attempt, even when the effect runs twice (React's development checks).
    if (status !== 'unknown' || startedAttempt.current === attempt) {
      return;
    }
    startedAttempt.current = attempt;

    const request = dispatch(
      authApi.endpoints.getCurrentUser.initiate(undefined, {
        subscribe: false,
        forceRefetch: true,
      }),
    );

    request.unwrap().then(
      () => {
        dispatch(sessionStarted());
      },
      (cause: unknown) => {
        const error = normalizeError(cause);

        if (error.code === 'UNAUTHENTICATED') {
          dispatch(sessionNotFound());
        } else if (error.code !== 'SESSION_EXPIRED') {
          setFailedAttempt(attempt);
        }
      },
    );
  }, [attempt, dispatch, status]);

  return {
    status,
    hasFailed: status === 'unknown' && failedAttempt === attempt,
    retry: () => {
      setAttempt((current) => current + 1);
    },
  };
}
