import { createSlice } from '@reduxjs/toolkit';

/**
 * Whether an Admin session is active (ARCHITECTURE_DESIGN.md Section 6.4).
 *
 * - `unknown`: the current-user call has not answered yet, so the application does not know.
 *   Routing waits, rather than sending a signed-in Admin to the sign-in page by mistake.
 * - `signed-in`: the current-user call found a session.
 * - `signed-out`: there is no session, or it has ended.
 */
export type SessionStatus = 'unknown' | 'signed-in' | 'signed-out';

/**
 * How this tab learned that there is no session.
 *
 * - `server`: the server ended it (it expired, or it was ended from another device). The Admin is
 *   told why (FR-AUTH-006), and a form keeps its content (ADR-22).
 * - `admin`: the Admin pressed Sign out. Nothing is kept, and nothing is said.
 * - `null`: not signed out yet, or no session was ever found.
 */
export type SessionEndedBy = 'server' | 'admin' | null;

export interface SessionState {
  status: SessionStatus;
  /** Client-only: it says how this tab found out, not anything the server holds. */
  endedBy: SessionEndedBy;
}

const initialState: SessionState = { status: 'unknown', endedBy: null };

/**
 * Only client-only flags live here. Who the Admin is comes from the current-user query (M3.4),
 * because the Admin's details are server data, and server data is never copied into a slice.
 */
const sessionSlice = createSlice({
  name: 'session',
  initialState,
  reducers: {
    /** The current-user call found an active session, or the Admin signed in. */
    sessionStarted(state) {
      state.status = 'signed-in';
      state.endedBy = null;
    },
    /** The server says the session is over (expiry, or ended elsewhere). The Admin is told why. */
    sessionEnded(state) {
      state.status = 'signed-out';
      state.endedBy = 'server';
    },
    /** The Admin signed out on purpose. */
    sessionSignedOut(state) {
      state.status = 'signed-out';
      state.endedBy = 'admin';
    },
    /** The current-user call found no session: the visitor never signed in, or the cookies are gone. */
    sessionNotFound(state) {
      state.status = 'signed-out';
      state.endedBy = null;
    },
  },
});

export const { sessionStarted, sessionEnded, sessionSignedOut, sessionNotFound } =
  sessionSlice.actions;
export const sessionReducer = sessionSlice.reducer;

export const selectSessionStatus = (state: { session: SessionState }): SessionStatus =>
  state.session.status;

export const selectSessionEndedBy = (state: { session: SessionState }): SessionEndedBy =>
  state.session.endedBy;
