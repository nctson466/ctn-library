export interface TimerApi {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const defaultTimers: TimerApi = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * Invokes an async callback-based function with a timeout fallback,
 * guaranteeing that `onResolved` is called AT MOST ONCE even if the callback arrives late.
 */
export function callOnceWithTimeout<T>(
  invoke: (resolve: (value: T) => void) => void,
  timeoutMs: number,
  fallbackValue: T,
  onResolved: (value: T) => void,
  timers: TimerApi = defaultTimers,
): void {
  let settled = false;
  const timerId = timers.setTimeout(() => {
    if (settled) return;
    settled = true;
    onResolved(fallbackValue);
  }, timeoutMs);

  invoke((value: T) => {
    if (settled) return;
    settled = true;
    timers.clearTimeout(timerId);
    onResolved(value);
  });
}

/**
 * Invokes an async operation with a deadline.
 * - If deadline expires first, `onTimeoutOrError` is called.
 * - If a late success arrives AFTER the deadline, `onSuccess` is STILL called so the UI can recover.
 */
export function callWithDeadline<T>(
  invoke: (resolve: (value: T) => void, reject: (err: unknown) => void) => void,
  timeoutMs: number,
  onSuccess: (value: T) => void,
  onTimeoutOrError: (err: unknown) => void,
  timers: TimerApi = defaultTimers,
): void {
  let completed = false;
  let timedOut = false;

  const timerId = timers.setTimeout(() => {
    if (completed) return;
    timedOut = true;
    onTimeoutOrError(new Error(`Timeout after ${timeoutMs}ms`));
  }, timeoutMs);

  invoke(
    (value: T) => {
      if (completed) return;
      completed = true;
      timers.clearTimeout(timerId);
      onSuccess(value);
    },
    (err: unknown) => {
      if (completed) return;
      completed = true;
      timers.clearTimeout(timerId);
      if (!timedOut) {
        onTimeoutOrError(err);
      }
    },
  );
}
