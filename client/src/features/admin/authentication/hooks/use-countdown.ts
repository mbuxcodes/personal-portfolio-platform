import { useEffect, useState } from 'react';

export interface Countdown {
  /** Whole seconds left. `0` when none is running or it has finished. */
  remainingSeconds: number;
  start: (seconds: number) => void;
}

/**
 * Counts down to a moment, once a second, and stops by itself at zero. The time left is worked out
 * from the clock each tick, so a tab that was asleep shows the true time when it wakes.
 */
export function useCountdown(): Countdown {
  const [deadline, setDeadline] = useState<number | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (deadline === null) {
      return;
    }

    const id = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= deadline) {
        clearInterval(id);
      }
    }, 1000);

    return () => {
      clearInterval(id);
    };
  }, [deadline]);

  return {
    remainingSeconds: deadline === null ? 0 : Math.max(0, Math.ceil((deadline - now) / 1000)),
    start: (seconds) => {
      const current = Date.now();
      setNow(current);
      setDeadline(current + seconds * 1000);
    },
  };
}

/** `905` seconds is `15:05`. */
export function formatCountdown(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
