import { Outlet } from 'react-router';
import { SessionGate } from '@/features/admin/authentication';

/**
 * The root of the whole admin area, sign-in included.
 *
 * - It makes the application find out whether the Admin has a session before any admin page, or
 *   the sign-in form, is shown (the gate). The check runs when the admin area is first opened, so
 *   a visitor to the public site never calls the current-user endpoint.
 * - It marks every admin page as not to be indexed (FR-AUTH-008). The tag exists only while an
 *   admin page is on screen, and the public pages never have it.
 */
export function AdminSessionRoute() {
  return (
    <>
      <meta name="robots" content="noindex, nofollow" />
      <SessionGate>
        <Outlet />
      </SessionGate>
    </>
  );
}
