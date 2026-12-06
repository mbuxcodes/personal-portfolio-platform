import { ADMIN_HOME_PATH, SIGN_IN_PATH } from './paths';

/** What the guard puts in the router's location state when it sends a visitor to sign in. */
export interface SignInLocationState {
  /** The admin address the visitor asked for, with its query string. */
  from: string;
}

/**
 * Reads where to go after sign-in, from the router's location state. Anything that is not an
 * admin address of this site (another site, a protocol-relative address, the sign-in page itself)
 * is refused and the Admin lands on the Dashboard, so the address can never send the Admin
 * elsewhere (an open redirect).
 */
export function readReturnPath(state: unknown): string {
  if (typeof state !== 'object' || state === null || !('from' in state)) {
    return ADMIN_HOME_PATH;
  }

  const { from } = state;
  if (typeof from !== 'string') {
    return ADMIN_HOME_PATH;
  }

  const isAdminAddress = from === ADMIN_HOME_PATH || from.startsWith(`${ADMIN_HOME_PATH}/`);
  const isSignIn = from === SIGN_IN_PATH || from.startsWith(`${SIGN_IN_PATH}?`);

  return isAdminAddress && !isSignIn && !from.includes('//') && !from.includes('\\')
    ? from
    : ADMIN_HOME_PATH;
}

/** The address without its query string or hash: the page a snapshot belongs to. */
export function pathnameOf(address: string): string {
  return address.split(/[?#]/)[0] ?? address;
}
