import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import worker from '../src/worker';

const schema = `
CREATE TABLE IF NOT EXISTS analytics_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  visitor_id TEXT,
  event_type TEXT NOT NULL,
  host TEXT,
  page TEXT,
  referrer TEXT,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  duration INTEGER,
  device TEXT,
  browser TEXT,
  os TEXT,
  language TEXT,
  screen TEXT,
  timezone TEXT,
  country TEXT,
  city TEXT,
  region TEXT,
  postal_code TEXT,
  bot_reason TEXT,
  timestamp TEXT NOT NULL DEFAULT (datetime('now'))
);`;

beforeAll(async () => {
	await env.DB.prepare(schema).run();
});

// cloudflare:test loads .dev.vars, which may contain the local BYPASS_AUTH
// flag. Tests that exercise the unauthenticated path clear it explicitly.
function envWithoutBypass(): Env {
	return {
		...env,
		BYPASS_AUTH: undefined,
		DEV_ADMIN_EMAIL: undefined,
		ADMIN_ALLOWED_EMAILS: undefined,
		ACCESS_TEAM_DOMAIN: undefined,
		ACCESS_AUD: undefined
	} as unknown as Env;
}

async function countRows(): Promise<number> {
	const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM analytics_events').first<{ n: number }>();
	return row!.n;
}

async function insertEvent(fields: {
	session_id: string;
	visitor_id?: string;
	host: string;
	page: string;
	referrer?: string | null;
	duration?: number | null;
	bot_reason?: string | null;
}): Promise<void> {
	await env.DB.prepare(
		`INSERT INTO analytics_events (
			session_id, visitor_id, event_type, host, page, referrer, duration,
			device, browser, os, language, screen, timezone, country, city, region, bot_reason
		) VALUES (?, ?, 'pageview', ?, ?, ?, ?, 'desktop', 'Chrome', 'Windows', 'en', '1920×1080', 'America/Phoenix', 'US', 'Phoenix', 'Arizona', ?)`
	)
		.bind(
			fields.session_id,
			fields.visitor_id ?? 'visitor-test',
			fields.host,
			fields.page,
			fields.referrer ?? null,
			fields.duration ?? null,
			fields.bot_reason ?? null
		)
		.run();
}

describe('worker routes', () => {
	it('falls through to the ASSETS binding for the Astro site', async () => {
		let seenRequest: Request | undefined;
		const assets = {
			fetch: async (request: Request) => {
				seenRequest = request;
				return new Response(
					'<html><head><title>Pobuda Estates</title></head><body><script src="/track.js" defer></script></body></html>',
					{ status: 200, headers: { 'content-type': 'text/html;charset=UTF-8' } }
				);
			}
		};
		const res = await worker.fetch(
			new Request('https://pobuda.estate/about'),
			{ ...envWithoutBypass(), ASSETS: assets } as unknown as Env
		);
		expect(res.status).toBe(200);
		expect(seenRequest?.url).toBe('https://pobuda.estate/about');
		expect(await res.text()).toContain('src="/track.js"');
	});

	it('refuses /admin without a verified Access identity', async () => {
		const res = await worker.fetch(new Request('https://pobuda.estate/admin'), envWithoutBypass());
		expect(res.status).toBe(302);
		expect(res.headers.get('location')).toBe('/admin/login');

		const configured = worker.fetch(
			new Request('https://pobuda.estate/admin', {
				headers: { 'Cf-Access-Jwt-Assertion': 'garbage' }
			}),
			{
				...envWithoutBypass(),
				ACCESS_TEAM_DOMAIN: 'pbdz.cloudflareaccess.com',
				ACCESS_AUD: 'aud-one'
			} as unknown as Env
		);
		expect((await configured).status).toBe(302);
	});

	it('404s /admin/login when Access trust is not configured', async () => {
		const res = await worker.fetch(
			new Request('https://pobuda.estate/admin/login'),
			envWithoutBypass()
		);
		expect(res.status).toBe(404);
	});

	it('stores a human pageview with the request host and sets cookies', async () => {
		const before = await countRows();
		const res = await worker.fetch(
			new Request('https://www.pobuda.estate/api/track', {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0',
					'cf-connecting-ip': '203.0.113.10',
					'cf-ipcountry': 'US'
				},
				body: JSON.stringify({
					session_id: 'ingest-session-01',
					event_type: 'pageview',
					page: '/contact',
					device: 'desktop',
					browser: 'Chrome',
					os: 'Windows',
					language: 'en',
					screen: '1920×1080',
					timezone: 'America/Phoenix'
				})
			}),
			envWithoutBypass()
		);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ ok: true });
		const setCookie = res.headers.get('set-cookie') ?? '';
		expect(setCookie).toContain('pobuda_sid=ingest-session-01');
		expect(setCookie).toContain('pobuda_vid=');
		expect(await countRows()).toBe(before + 1);
		const row = await env.DB.prepare(
			'SELECT host, page, bot_reason FROM analytics_events ORDER BY id DESC LIMIT 1'
		).first<{ host: string; page: string; bot_reason: string | null }>();
		expect(row).toEqual({ host: 'www.pobuda.estate', page: '/contact', bot_reason: null });
	});

	it('stores a bot hit with bot_reason and sets no cookie', async () => {
		const before = await countRows();
		const res = await worker.fetch(
			new Request('https://pobuda.estate/api/track', {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					'user-agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)',
					'cf-connecting-ip': '203.0.113.11'
				},
				body: JSON.stringify({ page: '/' })
			}),
			envWithoutBypass()
		);
		expect(res.status).toBe(200);
		expect(res.headers.get('set-cookie')).toBeNull();
		expect(await countRows()).toBe(before + 1);
		const row = await env.DB.prepare(
			'SELECT bot_reason FROM analytics_events ORDER BY id DESC LIMIT 1'
		).first<{ bot_reason: string | null }>();
		expect(row?.bot_reason).toBe('crawler-ua');
	});

	it('drops a POST carrying the opt-out cookie', async () => {
		const before = await countRows();
		const res = await worker.fetch(
			new Request('https://pobuda.estate/api/track', {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					'cf-connecting-ip': '203.0.113.12',
					cookie: 'pobuda_optout=1'
				},
				body: JSON.stringify({ page: '/' })
			}),
			envWithoutBypass()
		);
		expect(res.status).toBe(200);
		expect(await countRows()).toBe(before);
	});

	it('sets the opt-out cookie on GET /api/track?optout=1 and 404s other GETs', async () => {
		const res = await worker.fetch(
			new Request('https://pobuda.estate/api/track?optout=1'),
			envWithoutBypass()
		);
		expect(res.status).toBe(200);
		expect(res.headers.get('set-cookie')).toContain('pobuda_optout=1');
		const other = await worker.fetch(
			new Request('https://pobuda.estate/api/track'),
			envWithoutBypass()
		);
		expect(other.status).toBe(404);
	});

	it('rejects malformed JSON with 400', async () => {
		const res = await worker.fetch(
			new Request('https://pobuda.estate/api/track', {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					'cf-connecting-ip': '203.0.113.13'
				},
				body: 'not json'
			}),
			envWithoutBypass()
		);
		expect(res.status).toBe(400);
	});

	it(
		'returns 429 after the per-IP limit is exceeded (checked before body parsing)',
		async () => {
			const statuses: number[] = [];
			for (let i = 0; i < 61; i++) {
				const res = await worker.fetch(
					new Request('https://pobuda.estate/api/track', {
						method: 'POST',
						headers: {
							'content-type': 'application/json',
							'cf-connecting-ip': '203.0.113.99',
							cookie: 'pobuda_optout=1'
						},
						body: JSON.stringify({ page: '/' })
					}),
					envWithoutBypass()
				);
				statuses.push(res.status);
			}
			expect(statuses.slice(0, 60).every((s) => s === 200)).toBe(true);
			expect(statuses[60]).toBe(429);
		},
		30_000
	);
});

describe('admin dashboard', () => {
	it('renders host-scoped data, excludes bots from charts, counts known bots, and handles ranges', async () => {
		await env.DB.prepare('DELETE FROM analytics_events').run();
		await insertEvent({
			session_id: 'human-session-0001',
			visitor_id: 'visitor-human-0001',
			host: 'pobuda.estate',
			page: '/',
			referrer: 'https://www.google.com/',
			duration: 42
		});
		await insertEvent({
			session_id: 'human-session-0001',
			visitor_id: 'visitor-human-0001',
			host: 'pobuda.estate',
			page: '/services',
			referrer: 'https://www.google.com/',
			duration: 15
		});
		await insertEvent({
			session_id: 'bot-session-0001',
			host: 'pobuda.estate',
			page: '/bot-only-page',
			bot_reason: 'crawler-ua'
		});
		await insertEvent({
			session_id: 'bot-self-0001',
			host: 'pobuda.estate',
			page: '/',
			referrer: 'https://pobuda.estate/',
			duration: 0
		});
		await insertEvent({
			session_id: 'www-session-0001',
			host: 'www.pobuda.estate',
			page: '/www-only-secret',
			duration: 50
		});
		await insertEvent({
			session_id: 'other-session-0001',
			host: 'example.com',
			page: '/other-host-secret',
			duration: 50
		});

		const adminEnv = {
			...envWithoutBypass(),
			BYPASS_AUTH: 'true',
			DEV_ADMIN_EMAIL: 'dev@localhost'
		} as unknown as Env;

		const res = await worker.fetch(new Request('https://pobuda.estate/admin?days=1'), adminEnv);
		expect(res.status).toBe(200);
		expect(res.headers.get('cache-control')).toBe('no-store');
		const html = await res.text();
		expect(html).toContain('Traffic dashboard | Pobuda Estates');
		expect(html).toContain('2 events from people');
		expect(html).toContain('sessions (2 hits)');
		expect(html).toContain('/services');
		expect(html).toContain('Crawler user agent');
		expect(html).toContain('Self-referred 0s landing');
		expect(html).toContain('Phoenix, Arizona');
		expect(html).not.toContain('/bot-only-page');
		expect(html).not.toContain('/www-only-secret');
		expect(html).not.toContain('/other-host-secret');

		// The www hostname is a separate scope over the same database.
		const wwwRes = await worker.fetch(new Request('https://www.pobuda.estate/admin?days=1'), adminEnv);
		expect(wwwRes.status).toBe(200);
		const wwwHtml = await wwwRes.text();
		expect(wwwHtml).toContain('/www-only-secret');
		expect(wwwHtml).not.toContain('/services');

		// Invalid and non-numeric ranges fall back cleanly; empty ranges render.
		const bad = await worker.fetch(
			new Request('https://pobuda.estate/admin?days=abc&from=2026-02-30&to=2026-03-01'),
			adminEnv
		);
		expect(bad.status).toBe(200);
		expect(await bad.text()).toContain('Last 30d');

		const empty = await worker.fetch(
			new Request('https://pobuda.estate/admin?from=2020-01-01&to=2020-01-02'),
			adminEnv
		);
		expect(empty.status).toBe(200);
		expect(await empty.text()).toContain('0 events from people');

		const future = await worker.fetch(
			new Request('https://pobuda.estate/admin?from=2030-01-01&to=2030-01-02'),
			adminEnv
		);
		expect(future.status).toBe(200);
	});
});
