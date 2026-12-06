import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { baseApi, normalizeError } from '@/data-access';
import { Button } from '@/shared-ui/button';
import { TextInput } from '@/shared-ui/form';
import {
  editSnapshotCleared,
  selectEditSnapshot,
  sessionStarted,
  useAppDispatch,
  useAppSelector,
  useAppStore,
} from '@/state';
import { formatPageTitle } from '@/utils/format-page-title';
import { useSignInMutation } from '../api/auth-api';
import { FormAlert, FormStatus } from '../components/form-message';
import { formatCountdown, useCountdown } from '../hooks/use-countdown';
import { useSessionStatus } from '../hooks/use-session-status';
import { pathnameOf, readReturnPath } from '../lib/return-path';
import {
  describeSignInFailure,
  validateSignIn,
  type SignInFailure,
  type SignInFieldErrors,
} from '../lib/sign-in-errors';

export const SESSION_ENDED_MESSAGE = 'Your session has ended. Sign in again to continue.';
export const CHANGES_KEPT_MESSAGE = 'Your unsaved changes will be restored after you sign in.';
export const BLOCKED_MESSAGE = 'Too many failed attempts. Sign-in is paused for a while.';
export const UNBLOCKED_MESSAGE = 'You can try signing in again now.';

function blockedMessage(retryAfterSeconds: number | null): string {
  if (retryAfterSeconds === null) {
    return `${BLOCKED_MESSAGE} Try again later.`;
  }
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  return `${BLOCKED_MESSAGE} You can try again in about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}

/**
 * The sign-in page (FR-AUTH-001 to 004, 006).
 *
 * - The fields are not controlled: the browser keeps what was typed and the page reads it from the
 *   form at the moment of submit. A password is never copied into component state or the store, and
 *   the request's own state is reset as soon as the request settles.
 * - One request at a time: a ref refuses a second submit at once, and the button is disabled while
 *   a request runs or while sign-in is blocked.
 * - Focus: a problem with a field moves focus to the first such field. A problem with the form
 *   moves focus to the alert, so a screen reader reads it. The page's heading takes focus when the
 *   page opens (the router does that).
 * - A signed-in Admin who opens this page is sent on at once, to the page they asked for or the
 *   Dashboard.
 */
export function SignInPage() {
  const dispatch = useAppDispatch();
  const store = useAppStore();
  const location = useLocation();
  const { status, endedBy } = useSessionStatus();
  const snapshot = useAppSelector(selectEditSnapshot);
  const [signIn, request] = useSignInMutation();
  const countdown = useCountdown();

  const [fieldErrors, setFieldErrors] = useState<SignInFieldErrors>({});
  const [failure, setFailure] = useState<SignInFailure | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isRunning = useRef(false);

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);

  const returnPath = readReturnPath(location.state);
  const isBlocked = countdown.remainingSeconds > 0;
  const hasUnblocked =
    failure?.kind === 'blocked' && failure.retryAfterSeconds !== null && !isBlocked;

  // Nothing the previous session could see stays in the cache for the next one.
  useEffect(() => {
    dispatch(baseApi.util.resetApiState());
  }, [dispatch]);

  // A failure of the form is read out: focus goes to it once it is on screen.
  useEffect(() => {
    if (failure !== null && failure.kind !== 'fields') {
      alertRef.current?.focus();
    }
  }, [failure]);

  if (status === 'signed-in') {
    return <Navigate to={returnPath} replace />;
  }

  function fail(next: SignInFailure) {
    setFailure(next);
    if (next.kind === 'fields') {
      setFieldErrors(next.errors);
      focusFirstInvalid(next.errors);
    }
    if (next.kind === 'blocked' && next.retryAfterSeconds !== null) {
      countdown.start(next.retryAfterSeconds);
    }
  }

  function focusFirstInvalid(errors: SignInFieldErrors) {
    (errors.email ? emailRef : passwordRef).current?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isRunning.current || isBlocked) {
      return;
    }

    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');

    const problems = validateSignIn({ email, password });
    setFieldErrors(problems ?? {});
    setFailure(null);
    if (problems) {
      focusFirstInvalid(problems);
      return;
    }

    isRunning.current = true;
    setIsSubmitting(true);

    try {
      await signIn({ email, password }).unwrap();

      // Content kept for another page is not restored here, and not kept for later either.
      const kept = selectEditSnapshot(store.getState());
      if (kept !== null && kept.path !== pathnameOf(returnPath)) {
        dispatch(editSnapshotCleared());
      }
      dispatch(sessionStarted());
    } catch (cause) {
      fail(describeSignInFailure(normalizeError(cause)));
      if (passwordRef.current) {
        passwordRef.current.value = '';
      }
    } finally {
      request.reset();
      isRunning.current = false;
      setIsSubmitting(false);
    }
  }

  const keepsChanges = snapshot !== null && snapshot.path === pathnameOf(returnPath);

  return (
    <>
      <title>{formatPageTitle('Sign in', 'Admin')}</title>
      <h1 className="mb-6">Sign in</h1>

      <div className="flex flex-col gap-6">
        {endedBy === 'server' ? (
          <p role="status">
            {SESSION_ENDED_MESSAGE} {keepsChanges ? CHANGES_KEPT_MESSAGE : null}
          </p>
        ) : null}

        {failure?.kind === 'message' ? (
          <FormAlert ref={alertRef}>{failure.message}</FormAlert>
        ) : null}
        {failure?.kind === 'blocked' ? (
          <FormAlert ref={alertRef}>{blockedMessage(failure.retryAfterSeconds)}</FormAlert>
        ) : null}
        {isBlocked ? (
          <p>
            Time left: <strong>{formatCountdown(countdown.remainingSeconds)}</strong>
          </p>
        ) : null}
        <FormStatus>{hasUnblocked ? UNBLOCKED_MESSAGE : null}</FormStatus>

        <form
          noValidate
          aria-busy={isSubmitting}
          onSubmit={handleSubmit}
          className="flex flex-col gap-6"
        >
          <TextInput
            ref={emailRef}
            name="email"
            type="email"
            label="Email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            readOnly={isSubmitting}
            error={fieldErrors.email}
          />
          <TextInput
            ref={passwordRef}
            name="password"
            type="password"
            label="Password"
            autoComplete="current-password"
            required
            readOnly={isSubmitting}
            error={fieldErrors.password}
          />
          <Button type="submit" disabled={isSubmitting || isBlocked}>
            {isSubmitting ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>
      </div>
    </>
  );
}
