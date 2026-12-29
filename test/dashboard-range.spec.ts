import { describe, it, expect } from 'vitest';
import { resolveRange } from '../src/lib/dashboard';

const today = '2026-12-22';

describe('resolveRange', () => {
	it('falls back to 30 days for a days value that is not a number', () => {
		const r = resolveRange('abc', null, null, today);
		expect(r).toMatchObject({ isCustom: false, activeDays: 30, toDate: today, fromDate: '2026-11-23' });
	});

	it('ignores a custom range whose dates are not real YYYY-MM-DD dates', () => {
		expect(resolveRange(null, '2026-12-1', '2026-12-05', today).isCustom).toBe(false);
		expect(resolveRange(null, 'garbage', 'garbage', today).isCustom).toBe(false);
		expect(resolveRange(null, '2026-02-30', '2026-03-01', today).isCustom).toBe(false);
	});

	it('clamps a range in the future to today', () => {
		expect(resolveRange(null, '2027-01-05', '2027-01-05', today)).toMatchObject({
			isCustom: true,
			fromDate: today,
			toDate: today
		});
	});

	it('keeps an ordinary custom range, swaps reversed dates, and uses Phoenix local midnight', () => {
		expect(resolveRange(null, '2026-12-20', '2026-12-01', today)).toMatchObject({
			fromDate: '2026-12-01',
			toDate: '2026-12-20',
			since: '2026-12-01 07:00:00',
			until: '2026-12-21 06:59:59'
		});
	});

	it('keeps the presets and bounds days', () => {
		expect(resolveRange('1', null, null, today)).toMatchObject({ activeDays: 1, fromDate: today });
		expect(resolveRange('0', null, null, today).activeDays).toBe(1);
		expect(resolveRange('-5', null, null, today).activeDays).toBe(1);
		expect(resolveRange('1e9', null, null, today).activeDays).toBe(3660);
	});
});
