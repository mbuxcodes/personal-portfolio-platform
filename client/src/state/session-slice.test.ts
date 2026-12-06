import { describe, expect, it } from 'vitest';
import {
  selectSessionEndedBy,
  selectSessionStatus,
  sessionEnded,
  sessionNotFound,
  sessionReducer,
  sessionSignedOut,
  sessionStarted,
  type SessionState,
} from './session-slice';

const initial = sessionReducer(undefined, { type: 'test/init' });

describe('session reducer', () => {
  it('starts as unknown, because the current-user call has not answered', () => {
    expect(initial).toEqual({ status: 'unknown', endedBy: null });
  });

  it('becomes signed-in when a session is found', () => {
    expect(sessionReducer(initial, sessionStarted())).toEqual({
      status: 'signed-in',
      endedBy: null,
    });
  });

  it('becomes signed-out, ended by the server, when the server ends the session', () => {
    const signedIn = sessionReducer(initial, sessionStarted());

    expect(sessionReducer(signedIn, sessionEnded())).toEqual({
      status: 'signed-out',
      endedBy: 'server',
    });
  });

  it('becomes signed-out, ended by the Admin, when the Admin signs out', () => {
    const signedIn = sessionReducer(initial, sessionStarted());

    expect(sessionReducer(signedIn, sessionSignedOut())).toEqual({
      status: 'signed-out',
      endedBy: 'admin',
    });
  });

  it('becomes signed-out, ended by nobody, when no session was ever found', () => {
    expect(sessionReducer(initial, sessionNotFound())).toEqual({
      status: 'signed-out',
      endedBy: null,
    });
  });

  it('forgets how the session ended when the Admin signs in again', () => {
    const ended = sessionReducer(initial, sessionEnded());

    expect(sessionReducer(ended, sessionStarted())).toEqual({
      status: 'signed-in',
      endedBy: null,
    });
  });

  it('does not change the state it was given', () => {
    const before: SessionState = Object.freeze({ status: 'unknown', endedBy: null });

    expect(() => sessionReducer(before, sessionStarted())).not.toThrow();
    expect(before).toEqual({ status: 'unknown', endedBy: null });
  });

  it('holds two client-only flags and nothing else, so no server data is kept here', () => {
    const state = sessionReducer(initial, sessionStarted());

    expect(Object.keys(state)).toEqual(['status', 'endedBy']);
  });

  it('selects the status and how the session ended', () => {
    const state = { session: { status: 'signed-out', endedBy: 'server' } } as const;

    expect(selectSessionStatus(state)).toBe('signed-out');
    expect(selectSessionEndedBy(state)).toBe('server');
  });
});
