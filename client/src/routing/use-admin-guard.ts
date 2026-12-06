import { useLocation } from 'react-router';
import {
  SIGN_IN_PATH,
  useSessionStatus,
  type SignInLocationState,
} from '@/features/admin/authentication';

export interface AdminGuardResult {
  /** Whether the visitor may see the guarded admin pages. */
  isAllowed: boolean;
  /** Where a visitor who is not allowed goes, and what the sign-in page needs to bring them back. */
  signIn: { to: string; state: SignInLocationState | undefined };
}

/**
 * Decides whether the guarded admin pages may be shown (FR-AUTH-006, ARCHITECTURE_DESIGN.md
 * Section 6.3). Only a session found by the current-user call, or made by signing in, allows it.
 *
 * A visitor who is not allowed is sent to sign-in carrying the page they asked for, so they come
 * back to it afterward. The Admin who just pressed Sign out is the exception: they chose to leave,
 * so the next sign-in starts at the Dashboard.
 *
 * This decides what the client shows. The server's guard (M5.3) is the real protection of the data.
 */
export function useAdminGuard(): AdminGuardResult {
  const { status, endedBy } = useSessionStatus();
  const { pathname, search } = useLocation();

  return {
    isAllowed: status === 'signed-in',
    signIn: {
      to: SIGN_IN_PATH,
      state: endedBy === 'admin' ? undefined : { from: `${pathname}${search}` },
    },
  };
}
