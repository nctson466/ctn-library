import { describe, expect, it } from 'vitest';
import { callOnceWithTimeout, callWithDeadline, type TimerApi } from '../src/web/async-guard';

function createFakeTimers() {
  let nextId = 1;
  const scheduled = new Map<number, { fn: () => void; ms: number; cleared: boolean }>();

  const timers: TimerApi = {
    setTimeout(fn, ms) {
      const id = nextId++;
      scheduled.set(id, { fn, ms, cleared: false });
      return id;
    },
    clearTimeout(handle) {
      const entry = scheduled.get(handle as number);
      if (entry) entry.cleared = true;
    },
  };

  function fireAll() {
    for (const entry of scheduled.values()) {
      if (!entry.cleared) {
        entry.cleared = true;
        entry.fn();
      }
    }
  }

  return { timers, scheduled, fireAll };
}

describe('async-guard (getLocation & getCatalog timeout protection)', () => {
  describe('callOnceWithTimeout (getLocation 1.5s)', () => {
    it('resolves with callback value when arriving before deadline and cancels timer', () => {
      const { timers, scheduled, fireAll } = createFakeTimers();
      const calls: string[] = [];

      callOnceWithTimeout<string>(
        (resolve) => {
          resolve('q=rung+chuong');
        },
        1500,
        '',
        (val) => calls.push(val),
        timers,
      );

      expect(calls).toEqual(['q=rung+chuong']);
      expect(scheduled.get(1)?.cleared).toBe(true);
      fireAll();
      expect(calls).toEqual(['q=rung+chuong']);
    });

    it('falls back after deadline and ignores late callback (startWithHash called exactly once)', () => {
      const { timers, fireAll } = createFakeTimers();
      const calls: string[] = [];
      let lateResolve: ((v: string) => void) | undefined;

      callOnceWithTimeout<string>(
        (resolve) => {
          lateResolve = resolve;
        },
        1500,
        '',
        (val) => calls.push(val),
        timers,
      );

      // Deadline expires first
      fireAll();
      expect(calls).toEqual(['']);

      // Late callback arrives afterward — must be ignored!
      lateResolve?.('q=late');
      expect(calls).toEqual(['']);
    });

    it('falls back once when callback never arrives (multi-login Chrome hang)', () => {
      const { timers, fireAll } = createFakeTimers();
      const calls: string[] = [];

      callOnceWithTimeout<string>(
        () => {
          // Callback never invoked
        },
        1500,
        '',
        (val) => calls.push(val),
        timers,
      );

      expect(calls).toEqual([]);
      fireAll();
      expect(calls).toEqual(['']);
    });
  });

  describe('callWithDeadline (getCatalog 25s)', () => {
    it('delivers success before deadline without triggering error', () => {
      const { timers, scheduled, fireAll } = createFakeTimers();
      const ok: string[] = [];
      const errs: unknown[] = [];

      callWithDeadline<string>(
        (resolve) => resolve('{"v":1,"rows":[]}'),
        25_000,
        (val) => ok.push(val),
        (err) => errs.push(err),
        timers,
      );

      expect(ok).toEqual(['{"v":1,"rows":[]}']);
      expect(errs).toEqual([]);
      expect(scheduled.get(1)?.cleared).toBe(true);
      fireAll();
      expect(errs).toEqual([]);
    });

    it('calls error handler on timeout AND still accepts late success to recover UI', () => {
      const { timers, fireAll } = createFakeTimers();
      const ok: string[] = [];
      const errs: unknown[] = [];
      let lateResolve: ((v: string) => void) | undefined;

      callWithDeadline<string>(
        (resolve) => {
          lateResolve = resolve;
        },
        25_000,
        (val) => ok.push(val),
        (err) => errs.push(err),
        timers,
      );

      fireAll();
      expect(errs).toHaveLength(1);
      expect(ok).toEqual([]);

      // Late success arrives after error box was shown -> UI recovers!
      lateResolve?.('{"v":1,"rows":[["id1"]]}');
      expect(ok).toEqual(['{"v":1,"rows":[["id1"]]}']);
    });

    it('calls error handler when callback never arrives or rejects before deadline', () => {
      const { timers, fireAll } = createFakeTimers();
      const errs: unknown[] = [];

      callWithDeadline<string>(
        () => {},
        25_000,
        () => {},
        (err) => errs.push(err),
        timers,
      );
      fireAll();
      expect(errs).toHaveLength(1);

      const errs2: unknown[] = [];
      callWithDeadline<string>(
        (_resolve, reject) => reject(new Error('network fail')),
        25_000,
        () => {},
        (err) => errs2.push(err),
        timers,
      );
      expect(errs2).toHaveLength(1);
    });
  });
});
