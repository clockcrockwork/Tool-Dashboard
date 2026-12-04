import { describe, expect, it } from 'vitest';
import { countdownDays } from './countdown';

const NOW = new Date(2026, 10, 19, 10, 24, 36);

describe('countdown', () => {
  it('days until the date (年末まで 42日)', () => {
    expect(countdownDays('2026-12-31', NOW)).toBe('42');
    expect(countdownDays('2026-11-20', NOW)).toBe('1');
  });
  it('the day itself and past dates are 0', () => {
    expect(countdownDays('2026-11-19', NOW)).toBe('0');
    expect(countdownDays('2026-01-01', NOW)).toBe('0');
  });
  it('late in the evening still counts whole days', () => {
    expect(countdownDays('2026-11-20', new Date(2026, 10, 19, 23, 59, 59))).toBe('1');
  });
  it('an unreadable date shows –', () => {
    expect(countdownDays('', NOW)).toBe('–');
    expect(countdownDays('abc', NOW)).toBe('–');
  });
  it('summer time: a 25-hour or 23-hour day is still one day (review 2026-12-04 #23)', () => {
    const tz = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      // 2026-11-01: summer time ends (25 hours). 2026-03-08: it starts (23 hours).
      expect(countdownDays('2026-11-02', new Date(2026, 10, 1, 9, 0))).toBe('1');
      expect(countdownDays('2026-11-03', new Date(2026, 10, 1, 0, 0))).toBe('2');
      expect(countdownDays('2026-03-09', new Date(2026, 2, 8, 9, 0))).toBe('1');
      expect(countdownDays('2026-03-08', new Date(2026, 2, 7, 23, 59))).toBe('1');
    } finally {
      if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
    }
  });
});
