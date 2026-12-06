import {
  selectSessionEndedBy,
  selectSessionStatus,
  useAppSelector,
  type SessionEndedBy,
  type SessionStatus,
} from '@/state';

/** What the guard and the sign-in page need to know about the session. */
export function useSessionStatus(): { status: SessionStatus; endedBy: SessionEndedBy } {
  const status = useAppSelector(selectSessionStatus);
  const endedBy = useAppSelector(selectSessionEndedBy);

  return { status, endedBy };
}
