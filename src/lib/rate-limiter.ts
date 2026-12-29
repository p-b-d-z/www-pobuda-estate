/**
 * Strict rate limiting for /api/track (and any other endpoint that wants a
 * hard limit).
 *
 * Each limit key (one IP, or the global backstop) is its own Durable Object.
 * A Durable Object runs one call at a time, and `hit()` reads, compares and
 * writes its count with no await in between, so two requests can never both
 * read the same count and both get through. A KV read-then-write counter
 * loses updates under concurrency; cloudflare's Rate Limiting binding is
 * approximate and eventually consistent, so neither is a strict limit.
 */

import { DurableObject } from 'cloudflare:workers';
import { takeFromWindow, type WindowCount } from './rate-window';

const COUNT_KEY = 'count';

export class RateLimiter extends DurableObject<Env> {
	/** Counts one request. Returns false once `limit` is reached in this window. */
	hit(limit: number, windowSeconds: number): boolean {
		const stored = this.ctx.storage.kv.get<WindowCount>(COUNT_KEY);
		const { allowed, next } = takeFromWindow(stored, Date.now(), limit, windowSeconds);
		if (allowed) {
			this.ctx.storage.kv.put(COUNT_KEY, next);
			// Delete the object's storage once its window is over, so one-off IPs
			// don't leave a row behind forever.
			void this.ctx.storage.setAlarm((next.window + 1) * windowSeconds * 1000);
		}
		return allowed;
	}

	async alarm(): Promise<void> {
		await this.ctx.storage.deleteAll();
	}
}

export interface RateLimit {
	/** Durable Object name, e.g. `contact:ip:203.0.113.7`. */
	key: string;
	limit: number;
	windowSeconds: number;
}

/**
 * True if the request is within every limit. Limits are checked in order and
 * the first refusal stops the check. A request refused by a later limit has
 * already used its place in the earlier ones; that only ever errs on the
 * strict side.
 */
export async function withinLimits(env: Env, limits: RateLimit[]): Promise<boolean> {
	for (const { key, limit, windowSeconds } of limits) {
		// RPC stub: `hit` is async across the Durable Object boundary.
		const stub = env.RATE_LIMITER.get(env.RATE_LIMITER.idFromName(key)) as unknown as {
			hit(limit: number, windowSeconds: number): Promise<boolean>;
		};
		if (!(await stub.hit(limit, windowSeconds))) return false;
	}
	return true;
}
