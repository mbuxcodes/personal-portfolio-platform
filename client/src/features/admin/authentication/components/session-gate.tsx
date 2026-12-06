import type { ReactNode } from 'react';
import { ErrorState, LoadingState } from '@/shared-ui/feedback';
import { MAIN_CONTENT_ID } from '@/shared-ui/skip-link';
import { useSessionBootstrap } from '../hooks/use-session-bootstrap';

export const SESSION_CHECK_LABEL = 'Checking your session…';

/**
 * Shows nothing of the admin area until the application knows whether the Admin has a session
 * (status `unknown` becomes `signed-in` or `signed-out`). While it waits there is a plain loading
 * message, so neither the sign-in form nor a protected page can flash by, whichever the answer
 * turns out to be. If the check itself fails, the Admin can try again.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  const { status, hasFailed, retry } = useSessionBootstrap();

  if (status !== 'unknown') {
    return <>{children}</>;
  }

  return (
    <main id={MAIN_CONTENT_ID} tabIndex={-1}>
      {hasFailed ? (
        <ErrorState
          headingLevel={1}
          title="We could not check your session"
          message="We could not reach the server. Check your connection and try again."
          onRetry={retry}
        />
      ) : (
        <LoadingState size="page" label={SESSION_CHECK_LABEL} />
      )}
    </main>
  );
}
