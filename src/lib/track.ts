/**
 * Pageview beacon ingestion — POST /api/track (plus GET /api/track?optout=1).
 *
 * Every hit is stored in D1. Bot traffic is flagged and stored with the
 * signal in `bot_reason` (no cookies set) so the dashboard can count it while
 * leaving it out of every chart. Geography comes from Cloudflare's request
 * metadata (`request.cf`, `cf-ipcountry`) — no third-party call.
 */

import { classifyBotHit } from './bot-filter';
import { withinLimits } from './rate-limiter';

const COOKIE_PREFIX = 'pobuda';
const SESSION_COOKIE = `${COOKIE_PREFIX}_sid`;
const SESSION_MAX_AGE = 30 * 60; // 30 min
const VISITOR_COOKIE = `${COOKIE_PREFIX}_vid`;
const VISITOR_MAX_AGE = 365 * 24 * 60 * 60; // 1 year
const OPTOUT_COOKIE = `${COOKIE_PREFIX}_optout`;

function generateId(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function parseCookie(cookieHeader: string | null, name: string): string | null {
	if (!cookieHeader) return null;
	for (const part of cookieHeader.split(';')) {
		const [k, ...rest] = part.trim().split('=');
		if (k.trim() === name) return rest.join('=').trim() || null;
	}
	return null;
}

function str(v: unknown, max = 500): string | null {
	if (v === null || v === undefined) return null;
	const s = String(v).trim();
	return s ? s.slice(0, max) : null;
}

// Per-IP + global backstop, enforced by the RateLimiter Durable Object
// (rate-limiter.ts). A real visit fires one beacon per page (twice counting
// the unload beacon), so these ceilings are higher than a form endpoint's.
const MAX_EVENTS_PER_IP = 60;
const MAX_EVENTS_GLOBAL = 1000;
const WINDOW_SECONDS = 60;

// GET /api/track?optout=1 — sets a cookie on the calling browser so the site
// owner can exclude their own visits without editing code. The POST handler
// below drops any event carrying this cookie.
export function handleTrackOptOut(): Response {
	return new Response(
		JSON.stringify({ ok: true, message: 'This browser is now excluded from site analytics.' }),
		{
			status: 200,
			headers: {
				'content-type': 'application/json',
				'set-cookie': `${OPTOUT_COOKIE}=1; Path=/; Max-Age=31536000; SameSite=Lax; Secure`
			}
		}
	);
}

export async function handleTrack(
	request: Request<unknown, IncomingRequestCfProperties>,
	env: Env
): Promise<Response> {
	const ip = request.headers.get('cf-connecting-ip') || 'unknown';
	const allowed = await withinLimits(env, [
		{ key: `track:ip:${ip}`, limit: MAX_EVENTS_PER_IP, windowSeconds: WINDOW_SECONDS },
		{ key: 'track:global', limit: MAX_EVENTS_GLOBAL, windowSeconds: WINDOW_SECONDS }
	]);
	if (!allowed) {
		return Response.json({ ok: false }, { status: 429 });
	}

	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		return Response.json({ ok: false }, { status: 400 });
	}

	const cookieHeader = request.headers.get('cookie');

	// Owner self-exclude — dropped before touching the DB.
	if (parseCookie(cookieHeader, OPTOUT_COOKIE)) {
		return Response.json({ ok: true });
	}

	// Session ID: existing cookie takes priority (slides forward below); a
	// brand-new visit or a page-unload beacon racing ahead of the Set-Cookie
	// falls back to the client's own per-tab id from the body, so one real
	// visit isn't split into two sessions. Sanitized to a hex/uuid shape.
	const existingSid = parseCookie(cookieHeader, SESSION_COOKIE);
	const clientSid = (() => {
		const s = str(body.session_id, 64);
		return s && /^[A-Za-z0-9-]{8,64}$/.test(s) ? s : null;
	})();
	const sessionId = existingSid ?? clientSid ?? generateId();

	// Visitor ID: 1-year cookie, stays the same across sessions — lets the
	// dashboard tell new vs returning visitors apart.
	const existingVid = parseCookie(cookieHeader, VISITOR_COOKIE);
	const visitorId = existingVid ?? generateId();

	// Geography straight from Cloudflare — free, no third-party call, no
	// extra latency. `cf` is available directly on the Request in a Worker.
	const cf = request.cf;
	const country = request.headers.get('cf-ipcountry') ?? null;
	let city = (cf?.city as string | undefined) ?? null;
	const region = (cf?.region as string | undefined) ?? null;
	const postalCode = (cf?.postalCode as string | undefined) ?? null;
	const asOrganization = (cf?.asOrganization as string | undefined) ?? null;
	if (!city) {
		// Fallback: the Cloudflare PoP airport code from cf-ray (e.g.
		// "abc123-PHX" -> "PHX"). Coarse, but better than nothing.
		const cfRay = request.headers.get('cf-ray') ?? '';
		city = cfRay.match(/-([A-Z]{3})$/)?.[1] ?? null;
	}

	const screen = str(body.screen, 15);
	const language = str(body.language, 10);
	const timezone = str(body.timezone, 60);

	// Optional per-site policy exclusions go here, before the insert. Keep
	// them explicit and documented: a policy exclusion is not a bot rule.
	const referrer = str(body.referrer);

	// The requesting hostname. Multiple hostnames can share one Worker/D1;
	// the /admin dashboard filters on this so each host's traffic is kept
	// separate.
	const host = new URL(request.url).hostname;

	// Bot filter -- crawler/datacenter/headless traffic is stored with the
	// reason it was flagged, not dropped, so the dashboard can count known
	// bots while leaving them out of every chart. A bot gets no cookies, and
	// still gets ok, so it has no reason to retry.
	const botReason = classifyBotHit({ ua: request.headers.get('user-agent'), asOrganization, screen, language, timezone, country });

	await env.DB.prepare(
		`INSERT INTO analytics_events (
			session_id, visitor_id, event_type, host, page, referrer,
			utm_source, utm_medium, utm_campaign, duration,
			device, browser, os, language, screen, timezone,
			country, city, region, postal_code, bot_reason
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	)
		.bind(
			sessionId,
			visitorId,
			str(body.event_type, 50) ?? 'pageview',
			host,
			str(body.page),
			referrer,
			str(body.utm_source, 100),
			str(body.utm_medium, 100),
			str(body.utm_campaign, 100),
			typeof body.duration === 'number' ? Math.abs(Math.round(body.duration)) : null,
			str(body.device, 20),
			str(body.browser, 30),
			str(body.os, 30),
			language,
			screen,
			timezone,
			country,
			city,
			region,
			postalCode,
			botReason
		)
		.run();

	if (botReason) {
		return Response.json({ ok: true });
	}

	const headers = new Headers({ 'content-type': 'application/json' });
	// SameSite=Lax so the cookie is still sent on normal navigation. HttpOnly
	// is intentionally omitted — the client analytics script reads this
	// cookie to correlate events within a session; it holds only a random id,
	// never credentials, so JS read access is an acceptable tradeoff.
	headers.append(
		'set-cookie',
		`${SESSION_COOKIE}=${sessionId}; Path=/; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}; Secure`
	);
	headers.append(
		'set-cookie',
		`${VISITOR_COOKIE}=${visitorId}; Path=/; SameSite=Lax; Max-Age=${VISITOR_MAX_AGE}; Secure`
	);
	return new Response(JSON.stringify({ ok: true }), { headers });
}
