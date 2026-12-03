import { describe, expect, it } from 'vitest';
import {
  classNames,
  formatCurrencyFromCents,
  formatDate,
  formatDistance,
  formatMinutes,
  percent,
  relativeTime,
  titleCase,
} from './format';

describe('format helpers', () => {
  it('title-cases snake and kebab values', () => {
    expect(titleCase('in_transit')).toBe('In Transit');
    expect(titleCase('same-day')).toBe('Same Day');
    expect(titleCase('')).toBe('—');
  });

  it('formats distances and durations', () => {
    expect(formatDistance(12.345)).toBe('12.3 km');
    expect(formatDistance(Number.NaN)).toBe('—');
    expect(formatMinutes(45)).toBe('45 min');
    expect(formatMinutes(90)).toBe('1 hr 30 min');
    expect(formatMinutes(120)).toBe('2 hr');
  });

  it('formats currency from cents', () => {
    expect(formatCurrencyFromCents(100_000)).toContain('1,000');
    expect(formatCurrencyFromCents(null)).toBe('—');
  });

  it('formats percentages with a null guard', () => {
    expect(percent(92.34)).toBe('92.3%');
    expect(percent(null)).toBe('—');
  });

  it('renders a placeholder for invalid dates', () => {
    expect(formatDate('not-a-date')).toBe('—');
    expect(formatDate(null)).toBe('—');
  });

  it('describes relative time', () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 3_600_000);
    expect(relativeTime(twoHoursAgo)).toMatch(/hour/);
    expect(relativeTime(null)).toBe('—');
  });

  it('joins class names and drops falsy values', () => {
    expect(classNames('a', false, undefined, 'b', null)).toBe('a b');
  });
});
