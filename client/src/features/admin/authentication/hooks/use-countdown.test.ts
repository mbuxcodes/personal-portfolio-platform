import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatCountdown, useCountdown } from './use-countdown';

describe('formatCountdown', () => {
  it.each([
    [905, '15:05'],
    [60, '1:00'],
    [59, '0:59'],
    [0, '0:00'],
  ])('shows %i seconds as %s', (seconds, text) => {
    expect(formatCountdown(seconds)).toBe(text);
  });
});

describe('useCountdown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts down from the time given, and stops at zero', () => {
    const { result } = renderHook(() => useCountdown());
    expect(result.current.remainingSeconds).toBe(0);

    act(() => result.current.start(3));
    expect(result.current.remainingSeconds).toBe(3);

    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.remainingSeconds).toBe(2);

    act(() => vi.advanceTimersByTime(5000));
    expect(result.current.remainingSeconds).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('follows the clock, so a sleeping tab shows the true time when it wakes', () => {
    const { result } = renderHook(() => useCountdown());
    act(() => result.current.start(60));

    vi.setSystemTime(Date.now() + 45_000);
    act(() => vi.advanceTimersByTime(1000));

    expect(result.current.remainingSeconds).toBeLessThanOrEqual(15);
  });

  it('stops its timer when the page goes away', () => {
    const { result, unmount } = renderHook(() => useCountdown());
    act(() => result.current.start(10));
    expect(vi.getTimerCount()).toBe(1);

    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });
});
