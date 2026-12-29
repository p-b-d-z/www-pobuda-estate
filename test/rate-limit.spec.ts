import { env } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { takeFromWindow } from '../src/lib/rate-window';
import { withinLimits } from '../src/lib/rate-limiter';

describe('takeFromWindow', () => {
	it('allows up to the limit in one window, then refuses', () => {
		let stored;
		const results = [];
		for (let i = 0; i < 6; i++) {
			const r = takeFromWindow(stored, 1_000_000, 5, 900);
			results.push(r.allowed);
			stored = r.next;
		}
		expect(results).toEqual([true, true, true, true, true, false]);
	});

	it('starts a new window at zero', () => {
		const full = { window: Math.floor(1_000_000 / 900_000), count: 5 };
		expect(takeFromWindow(full, 1_000_000, 5, 900).allowed).toBe(false);
		expect(takeFromWindow(full, 1_000_000 + 900_000, 5, 900).allowed).toBe(true);
	});
});

describe('RateLimiter Durable Object', () => {
	it('accepts exactly 5 of 6 simultaneous requests from one IP', async () => {
		const limits = [{ key: 'test:track:ip:203.0.113.7', limit: 5, windowSeconds: 60 }];
		const results = await Promise.all(Array.from({ length: 6 }, () => withinLimits(env, limits)));
		expect(results.filter(Boolean)).toHaveLength(5);
	});

	it('refuses when the global backstop is full even if the IP is not', async () => {
		const global = { key: 'test:global-full', limit: 1, windowSeconds: 60 };
		expect(await withinLimits(env, [{ key: 'test:ip:a', limit: 5, windowSeconds: 60 }, global])).toBe(true);
		expect(await withinLimits(env, [{ key: 'test:ip:b', limit: 5, windowSeconds: 60 }, global])).toBe(false);
	});
});
