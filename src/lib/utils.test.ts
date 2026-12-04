import { describe, expect, it } from 'vitest';
import { cn, formatCompactCurrency, formatCurrency, formatTimeAgo } from './utils';

describe('utils', () => {
  it('merges class names cleanly', () => {
    expect(cn('px-2 py-1', 'px-4')).toBe('py-1 px-4');
  });

  it('formats INR currency', () => {
    expect(formatCurrency(125000)).toContain('1,25,000');
  });

  it('formats compact INR currency', () => {
    expect(formatCompactCurrency(15000000)).toBe('₹1.50 Cr');
    expect(formatCompactCurrency(250000)).toBe('₹2.50 L');
    expect(formatCompactCurrency(4500)).toBe('₹4.5 K');
  });

  it('formats relative time', () => {
    const recent = new Date(Date.now() - 15000).toISOString();
    expect(formatTimeAgo(recent)).toMatch(/\ds ago/);
  });
});
