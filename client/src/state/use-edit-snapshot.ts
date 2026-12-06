import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import {
  editSnapshotCleared,
  editSnapshotSaved,
  selectEditSnapshotForPath,
  type EditSnapshot,
} from './edit-snapshot-slice';
import { useAppDispatch, useAppStore } from './hooks';
import {
  selectHasUnsavedChanges,
  unsavedChangesCleared,
  unsavedChangesMarked,
} from './unsaved-changes-slice';

type SnapshotValues = EditSnapshot['values'];

/*
 * The two halves of ADR-22 (FR-AUTH-006): a form keeps what the Admin typed when the session ends
 * during editing, and gets it back after the Admin signs in again. Everything is in the memory of
 * the open page. Nothing is written to browser storage, and a reload loses it.
 *
 * A form that holds work worth keeping uses both hooks and nothing else:
 *
 *     const restored = useRestoredEdit();
 *     const [values, setValues] = useState(restored ?? initialValues);
 *     useSnapshotOnSessionExpiry(values);
 *
 * Never put a password in `values`: the snapshot is a copy of the form's content.
 */

/**
 * The content to start a form with after the Admin signed in again, or `null` when there is none.
 *
 * - Only a snapshot taken on THIS page is returned (`path` is the page's address), so content never
 *   lands in another form.
 * - It is returned once. The snapshot is cleared as soon as the form has mounted with it, so a
 *   second visit to the page starts empty.
 * - A restored form has unsaved changes again, so leaving it still warns (FR-ADMIN-GEN-002).
 *
 * Call it before the form's own state, and pass the result as the initial value.
 */
export function useRestoredEdit(): SnapshotValues | null {
  const store = useAppStore();
  const dispatch = useAppDispatch();
  const { pathname } = useLocation();
  const [restored] = useState(
    () => selectEditSnapshotForPath(store.getState(), pathname)?.values ?? null,
  );

  useEffect(() => {
    if (restored === null) {
      return;
    }

    dispatch(editSnapshotCleared());
    dispatch(unsavedChangesMarked());
  }, [dispatch, restored]);

  return restored;
}

/**
 * Keeps `values` in memory at the moment the server ends the session, when the form has unsaved
 * changes. A form with nothing unsaved has nothing to lose, so no snapshot is made for it.
 *
 * The Admin's own sign-out is not the server ending the session, and keeps nothing: the Admin
 * chose to leave.
 */
export function useSnapshotOnSessionExpiry(values: SnapshotValues): void {
  const store = useAppStore();
  const dispatch = useAppDispatch();
  const { pathname } = useLocation();
  const latest = useRef(values);

  useEffect(() => {
    latest.current = values;
  }, [values]);

  useEffect(() => {
    let wasEndedByServer = store.getState().session.endedBy === 'server';

    // The listener runs inside the dispatch that ends the session, before the page re-renders and
    // the form leaves the screen, so `latest` is still what the Admin had typed.
    return store.subscribe(() => {
      const state = store.getState();
      const isEndedByServer = state.session.endedBy === 'server';

      if (isEndedByServer && !wasEndedByServer && selectHasUnsavedChanges(state)) {
        dispatch(editSnapshotSaved({ path: pathname, values: latest.current }));
        dispatch(unsavedChangesCleared());
      }
      wasEndedByServer = isEndedByServer;
    });
  }, [dispatch, pathname, store]);
}
