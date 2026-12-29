/**
 * Fixed-window counter used by the RateLimiter Durable Object
 * (src/lib/rate-limiter.ts). Kept pure, with no Workers imports, so the
 * TLA-ts model and the unit tests can call the exact code the limiter runs.
 *
 * A window is `windowSeconds` long and starts on a multiple of it since the
 * Unix epoch, so every request in the same 15-minute (or 1-minute) slot shares
 * one count. A count from an earlier window is treated as 0.
 */

export interface WindowCount {
	/** Index of the window: floor(time / window length). */
	window: number;
	/** Requests allowed so far in that window. */
	count: number;
}

export function takeFromWindow(
	stored: WindowCount | undefined,
	nowMs: number,
	limit: number,
	windowSeconds: number
): { allowed: boolean; next: WindowCount } {
	const window = Math.floor(nowMs / (windowSeconds * 1000));
	const count = stored && stored.window === window ? stored.count : 0;
	if (count >= limit) {
		return { allowed: false, next: { window, count } };
	}
	return { allowed: true, next: { window, count: count + 1 } };
}
