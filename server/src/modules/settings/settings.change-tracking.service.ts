import { describeError, type Logger } from '#utils/logger';
import type { ContentArea, SettingRepository } from '#modules/settings/settings.repository';

/** The part of the Setting repository that the tracker uses. */
export type ContentChangeStore = Pick<SettingRepository, 'recordAreaChange'>;

export interface ContentChangeTrackerOptions {
  store: ContentChangeStore;
  /** Where a failure is written. Tracking never reports a failure any other way (ADR-24). */
  logger: Logger;
  /** The clock. Tests replace it. */
  now?: () => Date;
}

/**
 * The content change tracking service (ADR-24, A-11, FR-DASH-003; G-O8 confirms that tracking is
 * best effort).
 *
 * It records when a content area (projects, skills, experience, education, certifications, blog,
 * or settings) last changed. The Setting owns the record (`DATABASE_DESIGN.md` Section 6.9), and
 * the Dashboard reads it later (M10). Removal leaves nothing to inspect, so the time is recorded
 * explicitly after every create, change, status change, image change, and removal (C-4).
 *
 * Rules:
 *
 * - **Services call it, controllers never do.** A content service calls `recordChange` after its
 *   own write has succeeded, so a write that failed is never recorded. No controller or route
 *   imports this file, and a test reads every controller to keep it so.
 * - **A failure never fails the write.** The write has already happened and cannot be undone
 *   without a transaction, which this design does not use (TD-013). A failed record is logged, the
 *   Dashboard date stays stale until the next change, and the caller carries on (risk R-20).
 * - **Nothing private is ever returned.** The tracker returns only whether the change was
 *   recorded. The change list itself is read by the Dashboard service, never by a public or
 *   Settings mapper.
 */
export function createContentChangeTracker({
  store,
  logger,
  now = () => new Date(),
}: ContentChangeTrackerOptions) {
  return {
    /**
     * Records that `area` changed now.
     *
     * @returns `true` when the change was recorded, and `false` when it was not. It never throws,
     * so a caller can await it without a `try` and may ignore the result.
     */
    async recordChange(area: ContentArea): Promise<boolean> {
      try {
        if (await store.recordAreaChange(area, now())) return true;
        // `false` means there is no Setting to hold the record: setup has not run.
        logger.error('content_change_tracking_failed', { area, reason: 'setting_missing' });
      } catch (error) {
        logger.error('content_change_tracking_failed', { area, error: describeError(error) });
      }
      return false;
    },
  };
}

export type ContentChangeTracker = ReturnType<typeof createContentChangeTracker>;
