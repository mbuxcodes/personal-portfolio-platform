import { useEffect, useRef, useState, type FormEvent } from 'react';
import { normalizeError } from '@/data-access';
import { Button } from '@/shared-ui/button';
import { TextInput } from '@/shared-ui/form';
import { formatPageTitle } from '@/utils/format-page-title';
import { useChangePasswordMutation, useGetCurrentUserQuery } from '../api/auth-api';
import { FormAlert, FormStatus } from '../components/form-message';
import {
  describePasswordChangeFailure,
  validatePasswordChange,
  type PasswordFieldErrors,
} from '../lib/password-errors';

export const PASSWORD_CHANGED_MESSAGE =
  'Your password was changed. Use the new password the next time you sign in.';

/**
 * The account page: the Admin's password change (AUTH-05, FR-AUTH-009).
 *
 * - The fields are not controlled, so no password is copied into component state or the store, and
 *   the request's state is reset as soon as it settles. After a success the fields are emptied.
 * - Errors are shown at the field they belong to, in the client's own words by detail code. A
 *   failure of the form as a whole is an alert that takes focus.
 * - The session continues after a change: the server sends new credentials with the answer.
 * - If the session has ended, the guard sends the Admin to sign in, and this page says nothing.
 */
export function AccountPage() {
  const user = useGetCurrentUserQuery();
  const [changePassword, request] = useChangePasswordMutation();

  const [fieldErrors, setFieldErrors] = useState<PasswordFieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [isDone, setIsDone] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isRunning = useRef(false);

  const formRef = useRef<HTMLFormElement>(null);
  const currentRef = useRef<HTMLInputElement>(null);
  const newRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);

  // A failure or a confirmation is read out: focus goes to it once it is on screen.
  useEffect(() => {
    if (message) {
      alertRef.current?.focus();
    }
  }, [message]);

  useEffect(() => {
    if (isDone) {
      statusRef.current?.focus();
    }
  }, [isDone]);

  function focusFirstInvalid(errors: PasswordFieldErrors) {
    const target = errors.currentPassword ? currentRef : errors.newPassword ? newRef : confirmRef;
    target.current?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isRunning.current) {
      return;
    }

    const form = new FormData(event.currentTarget);
    const input = {
      currentPassword: String(form.get('currentPassword') ?? ''),
      newPassword: String(form.get('newPassword') ?? ''),
      confirmPassword: String(form.get('confirmPassword') ?? ''),
    };

    setMessage(null);
    setIsDone(false);
    const problems = validatePasswordChange(input);
    setFieldErrors(problems ?? {});
    if (problems) {
      focusFirstInvalid(problems);
      return;
    }

    isRunning.current = true;
    setIsSubmitting(true);

    try {
      await changePassword({
        currentPassword: input.currentPassword,
        newPassword: input.newPassword,
      }).unwrap();

      formRef.current?.reset();
      setIsDone(true);
    } catch (cause) {
      const failure = describePasswordChangeFailure(normalizeError(cause));

      if (failure.kind === 'fields') {
        setFieldErrors(failure.errors);
        focusFirstInvalid(failure.errors);
      } else if (failure.kind === 'message') {
        setMessage(failure.message);
      }
    } finally {
      request.reset();
      isRunning.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <>
      <title>{formatPageTitle('Account', 'Admin')}</title>
      <h1 className="mb-6">Account</h1>

      <div className="flex max-w-md flex-col gap-6">
        {user.data ? <p>Signed in as {user.data.email}</p> : null}

        <h2>Change password</h2>
        <p className="text-text-secondary">
          Use at least 12 characters. Changing your password ends your sessions on other devices.
        </p>

        {message ? <FormAlert ref={alertRef}>{message}</FormAlert> : null}
        <FormStatus ref={statusRef}>{isDone ? PASSWORD_CHANGED_MESSAGE : null}</FormStatus>

        <form
          ref={formRef}
          noValidate
          aria-busy={isSubmitting}
          onSubmit={handleSubmit}
          className="flex flex-col gap-6"
        >
          <TextInput
            ref={currentRef}
            name="currentPassword"
            type="password"
            label="Current password"
            autoComplete="current-password"
            required
            readOnly={isSubmitting}
            error={fieldErrors.currentPassword}
          />
          <TextInput
            ref={newRef}
            name="newPassword"
            type="password"
            label="New password"
            autoComplete="new-password"
            required
            readOnly={isSubmitting}
            error={fieldErrors.newPassword}
          />
          <TextInput
            ref={confirmRef}
            name="confirmPassword"
            type="password"
            label="Repeat the new password"
            autoComplete="new-password"
            required
            readOnly={isSubmitting}
            error={fieldErrors.confirmPassword}
          />
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Changing password…' : 'Change password'}
          </Button>
        </form>
      </div>
    </>
  );
}
