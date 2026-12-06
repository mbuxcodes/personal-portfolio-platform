import { Navigate, Outlet } from 'react-router';
import { useSignOut } from '@/features/admin/authentication';
import { AdminLayout } from '@/layouts';
import { useAdminGuard } from './use-admin-guard';

/** The admin layout with its Sign out control wired to the session. */
function AdminLayoutRoute() {
  const { signOut, isSigningOut } = useSignOut();

  return (
    <AdminLayout onSignOut={() => void signOut()} isSigningOut={isSigningOut}>
      <Outlet />
    </AdminLayout>
  );
}

/**
 * Wraps the admin pages that need a session, and gives them the admin layout. The layout is
 * inside the guard, so a visitor who is not allowed in never sees the admin navigation or the
 * Sign out control. The sign-in page is outside it.
 *
 * A visitor without a session is redirected to sign-in, replacing the entry in the history so the
 * Back button does not return to a page that cannot be shown. When the session ends while a page
 * is open, the same redirect happens at once.
 */
export function AdminGuard() {
  const { isAllowed, signIn } = useAdminGuard();

  if (!isAllowed) {
    return <Navigate to={signIn.to} state={signIn.state} replace />;
  }

  return <AdminLayoutRoute />;
}
