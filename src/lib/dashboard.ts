/**
 * /admin — traffic dashboard.
 *
 * Rendered as plain HTML strings with no framework and no client JS; the
 * custom date range uses a native `<form method="GET">` with two
 * `<input type="date">` fields.
 *
 * Known bots are left out of every number and chart. A session counts as a
 * bot when `classifyBotSession` (bot-filter.ts) says so. The Known Bots card
 * and the breakdown at the bottom count what was left out.
 *
 * Site-specific constants to adapt are grouped at the top.
 */

import { BOT_REASON_LABELS, classifyBotSession } from './bot-filter';
import { ADMIN_CSS } from './dashboard-css';

const SITE_NAME = 'Pobuda Estates';
/** Hostnames that count as internal referrers; the request host is added too. */
const SITE_HOSTS = new Set(['pobuda.estate', 'www.pobuda.estate']);
/** Site-local timezone used for "today" and chart day labels. */
const SITE_TIMEZONE = 'America/Phoenix';
/**
 * Fixed UTC offset in hours for the site timezone (Arizona is UTC-7, no DST).
 * For a DST zone, compute the offset per date with Intl or bucket in UTC.
 */
const SITE_UTC_OFFSET_HOURS = -7;

type Row = {
	id: number;
	session_id: string;
	visitor_id: string | null;
	event_type: string;
	host: string | null;
	page: string | null;
	referrer: string | null;
	utm_source: string | null;
	utm_medium: string | null;
	duration: number | null;
	device: string | null;
	browser: string | null;
	os: string | null;
	language: string | null;
	screen: string | null;
	timezone: string | null;
	country: string | null;
	city: string | null;
	region: string | null;
	postal_code: string | null;
	bot_reason: string | null;
	timestamp: string;
};

const PAGE_LIMIT = 10_000;

// ── site timezone helpers ─────────────────────────────────────────────────
// Day boundaries in the dashboard match the site's local timezone, not UTC.

function siteToday(): string {
	return new Date().toLocaleDateString('en-CA', { timeZone: SITE_TIMEZONE });
}

function tsToSiteDate(timestamp: string): string {
	const iso = timestamp.includes('T') ? timestamp : timestamp.replace(' ', 'T') + 'Z';
	return new Date(iso).toLocaleDateString('en-CA', { timeZone: SITE_TIMEZONE });
}

function addDays(dateStr: string, delta: number): string {
	const d = new Date(dateStr + 'T12:00:00Z');
	d.setUTCDate(d.getUTCDate() + delta);
	return d.toISOString().slice(0, 10);
}

function siteLocalMidnightUtcMs(dateStr: string): number {
	const [y, m, d] = dateStr.split('-').map(Number);
	return Date.UTC(y, m - 1, d) - SITE_UTC_OFFSET_HOURS * 3_600_000;
}

function formatSqlUtc(ms: number): string {
	return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

function siteMidnightUtc(dateStr: string): string {
	return formatSqlUtc(siteLocalMidnightUtcMs(dateStr));
}

/** Inclusive end of a local calendar day, expressed in the same format as timestamps. */
function siteDayEndUtc(dateStr: string): string {
	return formatSqlUtc(siteLocalMidnightUtcMs(addDays(dateStr, 1)) - 1000);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Longest range the dashboard will draw: ten years of days. */
const MAX_DAYS = 3660;

/** A `YYYY-MM-DD` string naming a real calendar day. Never throws. */
function isCalendarDate(value: string): boolean {
	if (!DATE_RE.test(value)) return false;
	const d = new Date(value + 'T12:00:00Z');
	return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export interface DashboardRange {
	isCustom: boolean;
	fromDate: string;
	toDate: string;
	since: string;
	until: string | undefined;
	activeDays: number | null;
}

/**
 * Turns the `days`, `from` and `to` query parameters into the range the
 * dashboard queries and draws. Never throws, and always returns
 * fromDate <= toDate <= today. A custom range needs two real `YYYY-MM-DD`
 * dates; anything else falls back to the `days` presets. A `days` value that
 * isn't a number falls back to 30. TLA-ts found the old inline version
 * crashing on `?days=abc` and drawing a backwards range for future dates
 * (see decisions.md, 2026-12-22).
 */
export function resolveRange(
	daysParam: string | null,
	fromParam: string | null,
	toParam: string | null,
	today: string
): DashboardRange {
	if (fromParam && toParam && isCalendarDate(fromParam) && isCalendarDate(toParam)) {
		let fromDate = fromParam <= toParam ? fromParam : toParam;
		let toDate = fromParam <= toParam ? toParam : fromParam;
		if (toDate > today) toDate = today;
		if (fromDate > toDate) fromDate = toDate;
		return {
			isCustom: true,
			fromDate,
			toDate,
			since: siteMidnightUtc(fromDate),
			until: siteDayEndUtc(toDate),
			activeDays: null
		};
	}
	const parsed = Math.floor(Number(daysParam ?? 30));
	const activeDays = Number.isFinite(parsed) ? Math.min(MAX_DAYS, Math.max(1, parsed)) : 30;
	const fromDate = addDays(today, -(activeDays - 1));
	return {
		isCustom: false,
		fromDate,
		toDate: today,
		since: siteMidnightUtc(fromDate),
		until: undefined,
		activeDays
	};
}

function datesBetween(from: string, to: string): string[] {
	const dates: string[] = [];
	const end = new Date(to + 'T12:00:00Z').getTime();
	for (let t = new Date(from + 'T12:00:00Z').getTime(); t <= end; t += 86_400_000) {
		dates.push(new Date(t).toISOString().slice(0, 10));
	}
	return dates;
}

// ── aggregation helpers ───────────────────────────────────────────────────

function topN(map: Record<string, number>, n = 10): [string, number][] {
	return Object.entries(map)
		.sort(([, a], [, b]) => b - a)
		.slice(0, n);
}

function pct(n: number, total: number): number {
	return total ? Math.round((n / total) * 100) : 0;
}

function fmtDuration(secs: number): string {
	if (!secs || secs < 0) return '—';
	const m = Math.floor(secs / 60);
	const s = Math.round(secs % 60);
	return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function canonicalSource(raw: string): string {
	const s = raw.trim().toLowerCase();
	if (s === 'ig' || s === 'insta' || s === 'instagram') return 'Instagram';
	if (s === 'fb' || s === 'facebook' || s === 'meta') return 'Facebook';
	if (s === 'google' || s === 'goog' || s === 'adwords' || s === 'gads' || s === 'google_ads') return 'Google';
	if (s === 'bing') return 'Bing';
	if (s === 'reddit') return 'Reddit';
	if (s === 'linkedin' || s === 'li') return 'LinkedIn';
	if (s === 'twitter' || s === 'x') return 'X/Twitter';
	if (s === 'email' || s === 'newsletter') return 'Email';
	const t = raw.trim();
	return t ? t.charAt(0).toUpperCase() + t.slice(1) : 'Direct';
}

function trafficSource(e: Row, internalHosts: ReadonlySet<string>): string {
	if (e.utm_source) return canonicalSource(e.utm_source);
	if (!e.referrer) return 'Direct';
	try {
		const host = new URL(e.referrer).hostname.replace(/^www\./, '').toLowerCase();
		if (internalHosts.has(host)) return '(internal)';
		if (host.includes('google')) return 'Google';
		if (host.includes('bing')) return 'Bing';
		if (host.includes('facebook') || host.includes('fb.com')) return 'Facebook';
		if (host.includes('linkedin')) return 'LinkedIn';
		if (host.includes('twitter') || host === 'x.com' || host.includes('t.co')) return 'X/Twitter';
		return host;
	} catch {
		return 'Direct';
	}
}

/**
 * Count distinct SESSIONS grouped by a per-event attribute, each session
 * attributed to the first non-null value seen for it. Used for every
 * "breakdown" tile (source / device / browser / OS / language / country) so
 * a multi-page visit can't inflate a bucket.
 */
function sessionCountsBy(events: Row[], pick: (e: Row) => string | null): Record<string, number> {
	const seen = new Map<string, string>();
	for (const e of events) {
		if (seen.has(e.session_id)) continue;
		const v = pick(e);
		if (v) seen.set(e.session_id, v);
	}
	const counts: Record<string, number> = {};
	for (const v of seen.values()) counts[v] = (counts[v] ?? 0) + 1;
	return counts;
}

const regionNames = (() => {
	try {
		return new Intl.DisplayNames(['en'], { type: 'region' });
	} catch {
		return null;
	}
})();
const languageNames = (() => {
	try {
		return new Intl.DisplayNames(['en'], { type: 'language' });
	} catch {
		return null;
	}
})();

function displayCountry(code: string): string {
	try {
		return regionNames?.of(code) ?? code;
	} catch {
		return code;
	}
}

function displayLanguage(code: string): string {
	try {
		return languageNames?.of(code) ?? code;
	} catch {
		return code;
	}
}

// ── data fetching ─────────────────────────────────────────────────────────

// `host` scopes every query to the hostname the dashboard is being viewed
// from -- multiple hostnames can share this same D1 database, so without this
// filter each host's dashboard would show the other's traffic mixed in.

async function fetchEvents(
	db: D1Database,
	host: string,
	since: string,
	until?: string
): Promise<{ events: Row[]; truncated: boolean }> {
	const stmt = until
		? db
				.prepare(`SELECT * FROM analytics_events WHERE host = ? AND timestamp >= ? AND timestamp <= ? ORDER BY id LIMIT ?`)
				.bind(host, since, until, PAGE_LIMIT)
		: db
				.prepare(`SELECT * FROM analytics_events WHERE host = ? AND timestamp >= ? ORDER BY id LIMIT ?`)
				.bind(host, since, PAGE_LIMIT);
	const { results } = await stmt.all<Row>();
	return { events: results, truncated: results.length === PAGE_LIMIT };
}

async function getReturningVisitorIds(db: D1Database, host: string, since: string, until?: string): Promise<Set<string>> {
	const periodClause = until ? 'curr.timestamp >= ? AND curr.timestamp <= ?' : 'curr.timestamp >= ?';
	const bindings = until ? [host, since, until, host] : [host, since, host];
	const { results } = await db
		.prepare(
			`SELECT DISTINCT curr.visitor_id AS vid
			 FROM analytics_events curr
			 WHERE curr.host = ?
			   AND ${periodClause}
			   AND curr.visitor_id IS NOT NULL
			   AND EXISTS (
			     SELECT 1 FROM analytics_events prev
			     WHERE prev.visitor_id = curr.visitor_id
			       AND prev.host = ?
			       AND prev.bot_reason IS NULL
			       AND prev.session_id != curr.session_id
			       AND prev.timestamp < curr.timestamp
			   )`
		)
		.bind(...bindings)
		.all<{ vid: string }>();
	return new Set(results.map((r) => r.vid));
}

// ── HTML render helpers ───────────────────────────────────────────────────

function esc(s: string): string {
	return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function metricCard(label: string, value: string, sub?: string): string {
	return `<div class="admin-card">
		<p class="admin-metric-label">${esc(label)}</p>
		<p class="admin-metric-value">${esc(value)}</p>
		${sub ? `<p class="admin-metric-sub">${esc(sub)}</p>` : ''}
	</div>`;
}

function barChart(data: [string, number][], total: number): string {
	if (!data.length) return `<p class="admin-empty">No data yet</p>`;
	return `<div class="admin-barchart">${data
		.map(
			([label, count]) => `<div class="admin-bar-row">
				<span class="admin-bar-label" title="${esc(label)}">${esc(label || '/')}</span>
				<div class="admin-bar-track"><div class="admin-bar-fill" style="width:${pct(count, total)}%"></div></div>
				<span class="admin-bar-count">${count.toLocaleString()} (${pct(count, total)}%)</span>
			</div>`
		)
		.join('')}</div>`;
}

function niceMax(peak: number): number {
	if (peak <= 0) return 10;
	return Math.ceil(Math.ceil(peak * 1.25) / 5) * 5;
}

// Tick values for the y axis, largest first. Positions are derived from each
// value rather than spaced evenly, so the midpoint label stays truthful even
// when max/2 is fractional (niceMax returns multiples of 5, so a max of 15
// would otherwise put a "8" label at the 7.5 line).
function yTicks(max: number): { value: number; topPct: number }[] {
	const values = [...new Set([max, Math.round(max / 2), 0])].filter((v) => v >= 0);
	return values.map((value) => ({ value, topPct: max > 0 ? (1 - value / max) * 100 : 100 }));
}

function yAxis(max: number): string {
	return `<span class="admin-daychart-ylabel">Sessions</span>
	<div class="admin-daychart-yaxis" aria-hidden="true">
		${yTicks(max)
			.map((t) => `<span class="admin-daychart-tick" style="top:${t.topPct}%">${t.value.toLocaleString()}</span>`)
			.join('')}
	</div>
	<div class="admin-daychart-grid" aria-hidden="true">
		${yTicks(max)
			.map((t) => `<span style="top:${t.topPct}%"></span>`)
			.join('')}
	</div>`;
}

function dayChart(counts: Record<string, number>, dates: string[]): string {
	const peak = Math.max(...dates.map((d) => counts[d] ?? 0), 0);
	const max = niceMax(peak);
	const isLine = dates.length > 14;
	const fmt = (d: string) =>
		new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
	const plural = (v: number) => `${v.toLocaleString()} session${v === 1 ? '' : 's'}`;

	if (isLine) {
		const xPct = (i: number) => (dates.length > 1 ? (i / (dates.length - 1)) * 100 : 50);
		const yPct = (d: string) => 100 - (max > 0 ? ((counts[d] ?? 0) / max) * 100 : 0);
		const points = dates.map((d, i) => `${xPct(i)},${yPct(d)}`).join(' ');
		const n = Math.min(6, dates.length);
		const labelIdxs = Array.from({ length: n }, (_, i) => Math.round((i * (dates.length - 1)) / Math.max(n - 1, 1)));
		// One full-height hit column per data point, centred on that point, so a
		// peak is hoverable anywhere in its column rather than only on the 1.5px
		// stroke itself. The dot and tooltip are drawn at --y (the point's own
		// height), not at the cursor, so they track the data and not the mouse.
		const span = dates.length > 1 ? 100 / (dates.length - 1) : 100;
		const hits = dates
			.map((d, i) => {
				const left = Math.max(0, xPct(i) - span / 2);
				const width = Math.min(span, 100 - left);
				// A centred tooltip on the first or last point overhangs the card
				// (measured: 24px past the right edge at 1100px wide). Points near
				// either end anchor their tooltip inward instead.
				const edge = xPct(i) < 5 ? ' is-start' : xPct(i) > 95 ? ' is-end' : '';
				return `<div class="admin-daychart-hit${edge}" style="left:${left}%;width:${width}%;--y:${yPct(d)}%" data-label="${esc(fmt(d))}: ${plural(counts[d] ?? 0)}"></div>`;
			})
			.join('');
		return `<div class="admin-daychart">
			<div class="admin-daychart-plot">
				${yAxis(max)}
				<div class="admin-daychart-area">
					<svg viewBox="0 0 100 100" preserveAspectRatio="none" class="admin-daychart-svg" aria-hidden="true">
						<polyline points="${points}" fill="none" stroke="var(--admin-accent)" stroke-width="1.5" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" />
					</svg>
					${hits}
				</div>
			</div>
			<div class="admin-daychart-labels">
				${labelIdxs.map((idx) => `<span style="left:${xPct(idx)}%">${esc(fmt(dates[idx]))}</span>`).join('')}
			</div>
		</div>`;
	}

	return `<div class="admin-daychart">
		<div class="admin-daychart-plot">
			${yAxis(max)}
			<div class="admin-daychart-area admin-daychart-bars">
				${dates
					.map((d) => {
						const v = counts[d] ?? 0;
						const hPct = max > 0 ? (v / max) * 100 : 0;
						return `<div class="admin-daybar" title="${esc(fmt(d))}: ${plural(v)}">
							${v > 0 ? `<span class="admin-daybar-count">${v}</span>` : ''}
							<div class="admin-daybar-fill" style="height:${Math.max(hPct, v > 0 ? 2 : 0)}%"></div>
							<span class="admin-daybar-label">${esc(fmt(d))}</span>
						</div>`;
					})
					.join('')}
			</div>
		</div>
	</div>`;
}

// ── main entry ─────────────────────────────────────────────────────────────

export async function renderDashboard(request: Request, env: Env, email: string): Promise<Response> {
	const url = new URL(request.url);
	const params = url.searchParams;
	const today = siteToday();

	const { isCustom, fromDate, toDate, since, until, activeDays } = resolveRange(
		params.get('days'),
		params.get('from'),
		params.get('to'),
		today
	);

	const db = env.DB;
	const host = url.hostname;
	const [{ events: allEvents, truncated }, returningVisitorIds] = await Promise.all([
		fetchEvents(db, host, since, until),
		getReturningVisitorIds(db, host, since, until)
	]);
	const allDates = datesBetween(fromDate, toDate);

	// Split known bots out before any counting. Every figure below is
	// computed from `events`, which holds human sessions only.
	const eventsBySession = new Map<string, Row[]>();
	for (const e of allEvents) {
		const list = eventsBySession.get(e.session_id);
		if (list) list.push(e);
		else eventsBySession.set(e.session_id, [e]);
	}
	const botReasonBySession = new Map<string, string>();
	for (const [sid, list] of eventsBySession) {
		const reason = classifyBotSession(list);
		if (reason) botReasonBySession.set(sid, reason);
	}
	const events = allEvents.filter((e) => !botReasonBySession.has(e.session_id));
	const botSessions = botReasonBySession.size;
	const botHits = allEvents.length - events.length;
	const botReasonCounts: Record<string, number> = {};
	for (const reason of botReasonBySession.values()) {
		const label = BOT_REASON_LABELS[reason] ?? reason;
		botReasonCounts[label] = (botReasonCounts[label] ?? 0) + 1;
	}
	const topBotReasons = topN(botReasonCounts);

	const pageviews = events.filter((e) => e.event_type === 'pageview');

	const sortedDurations = pageviews
		.map((e) => e.duration)
		.filter((d): d is number => typeof d === 'number' && d > 5)
		.sort((a, b) => a - b);
	const medianDuration =
		sortedDurations.length === 0
			? 0
			: sortedDurations.length % 2 === 1
				? sortedDurations[(sortedDurations.length - 1) / 2]
				: Math.round((sortedDurations[sortedDurations.length / 2 - 1] + sortedDurations[sortedDurations.length / 2]) / 2);

	const uniqueSessions = new Set(events.map((e) => e.session_id)).size;

	const sessionPageCount: Record<string, number> = {};
	pageviews.forEach((e) => {
		sessionPageCount[e.session_id] = (sessionPageCount[e.session_id] ?? 0) + 1;
	});
	const bounceCount = Object.values(sessionPageCount).filter((c) => c === 1).length;
	const bounceRate = uniqueSessions ? pct(bounceCount, uniqueSessions) : 0;

	const sessionsByDaySets: Record<string, Set<string>> = {};
	events.forEach((e) => {
		const d = tsToSiteDate(e.timestamp);
		(sessionsByDaySets[d] ??= new Set()).add(e.session_id);
	});
	const sessionsByDay: Record<string, number> = {};
	for (const [d, set] of Object.entries(sessionsByDaySets)) sessionsByDay[d] = set.size;

	const pageCounts: Record<string, number> = {};
	pageviews.forEach((e) => {
		if (e.page) pageCounts[e.page] = (pageCounts[e.page] ?? 0) + 1;
	});
	const topPages = topN(pageCounts);

	const internalHosts = new Set<string>();
	for (const h of SITE_HOSTS) {
		internalHosts.add(h.toLowerCase());
		internalHosts.add(h.replace(/^www\./, '').toLowerCase());
	}
	internalHosts.add(host.toLowerCase());
	internalHosts.add(host.replace(/^www\./, '').toLowerCase());
	const sourceCounts = sessionCountsBy(events, (e) => trafficSource(e, internalHosts));
	const topSources = topN(sourceCounts);
	const totalSources = Object.values(sourceCounts).reduce((a, b) => a + b, 0);

	const sessionCountry = new Map<string, string>();
	events.forEach((e) => {
		if (e.country && !sessionCountry.has(e.session_id)) sessionCountry.set(e.session_id, displayCountry(e.country));
	});
	const countryCounts: Record<string, number> = {};
	for (const name of sessionCountry.values()) countryCounts[name] = (countryCounts[name] ?? 0) + 1;
	const topCountries = topN(countryCounts, 8);
	const geolocatedSessions = sessionCountry.size;

	const deviceCounts = sessionCountsBy(events, (e) =>
		e.device === 'desktop' ? 'Desktop' : e.device === 'mobile' ? 'Mobile' : e.device === 'tablet' ? 'Tablet' : null
	);
	const totalDevices = Object.values(deviceCounts).reduce((a, b) => a + b, 0);

	const browserCounts = sessionCountsBy(events, (e) => e.browser);
	const topBrowsers = topN(browserCounts, 6);
	const totalBrowsers = Object.values(browserCounts).reduce((a, b) => a + b, 0);

	const osCounts = sessionCountsBy(events, (e) => e.os);
	const topOS = topN(osCounts, 6);
	const totalOS = Object.values(osCounts).reduce((a, b) => a + b, 0);

	const langCounts = sessionCountsBy(events, (e) => (e.language ? displayLanguage(e.language) : null));
	const topLangs = topN(langCounts, 6);
	const totalLangs = Object.values(langCounts).reduce((a, b) => a + b, 0);

	const sessionPlace = new Map<string, string>();
	for (const e of events) {
		if (sessionPlace.has(e.session_id)) continue;
		if (!e.city && !e.region) continue;
		const label = e.city && e.region ? `${e.city}, ${e.region}` : e.city || e.region!;
		sessionPlace.set(e.session_id, label);
	}
	const placeCounts: Record<string, number> = {};
	for (const place of sessionPlace.values()) placeCounts[place] = (placeCounts[place] ?? 0) + 1;
	const topPlaces = topN(placeCounts, 10);
	const totalPlace = sessionPlace.size;

	const sessionVisitorId = new Map<string, string | null>();
	for (const e of events) {
		if (!sessionVisitorId.has(e.session_id)) sessionVisitorId.set(e.session_id, e.visitor_id ?? null);
		else if (sessionVisitorId.get(e.session_id) == null && e.visitor_id) sessionVisitorId.set(e.session_id, e.visitor_id);
	}
	let newSessions = 0;
	let returningSessions = 0;
	let unknownSessions = 0;
	for (const vid of sessionVisitorId.values()) {
		if (vid == null) unknownSessions++;
		else if (returningVisitorIds.has(vid)) returningSessions++;
		else newSessions++;
	}

	// ── render ────────────────────────────────────────────────────────────

	const dayLinks = [1, 7, 30, 365].map((d) => ({
		d,
		label: d === 1 ? 'Today' : d === 365 ? '1yr' : `${d}d`,
		href: `?days=${d}`,
		active: !isCustom && d === activeDays
	}));

	const rangeLabel = `${fromDate} – ${toDate}`;

	const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="robots" content="noindex, nofollow" />
<title>Traffic dashboard | ${SITE_NAME}</title>
<style>${ADMIN_CSS}</style>
</head>
<body class="admin-body">
	<div class="wrap admin-wrap">
		<div class="admin-header">
			<div>
				<h1 class="admin-title">Traffic dashboard${url.hostname.startsWith('dev.') ? ` <span class="admin-env-pill">Dev environment</span>` : ''}</h1>
				<p class="admin-subtitle">${events.length.toLocaleString()} events from people · <span class="tabular-nums">${esc(rangeLabel)}</span> · signed in as ${esc(email)}</p>
			</div>
			<div class="admin-header-actions">
				<div class="admin-presets">
					${dayLinks
						.map(
							({ label, href, active }) =>
								`<a href="${href}" class="admin-preset${active ? ' admin-preset-active' : ''}">${esc(label)}</a>`
						)
						.join('')}
					<form method="GET" class="admin-custom-range${isCustom ? ' admin-custom-range-active' : ''}">
						<span class="admin-custom-label">Custom</span>
						<input type="date" name="from" value="${esc(fromDate)}" max="${esc(toDate)}" />
						<span class="admin-custom-sep">–</span>
						<input type="date" name="to" value="${esc(toDate)}" min="${esc(fromDate)}" max="${esc(today)}" />
						<button type="submit">Apply</button>
					</form>
				</div>
				<a href="/admin/logout" class="admin-signout">Sign out</a>
			</div>
		</div>

		${
			truncated
				? `<div class="admin-warning">Showing the first ${allEvents.length.toLocaleString()} events for this range — there may be more. Stats below cover only this page.</div>`
				: ''
		}

		<div class="admin-metrics">
			${metricCard('Page Views', pageviews.length.toLocaleString())}
			${metricCard('Sessions', uniqueSessions.toLocaleString(), 'distinct visits; each can span many page views')}
			${metricCard('Median Duration', fmtDuration(medianDuration), 'per page view')}
			${metricCard('Bounce Rate', `${bounceRate}%`, 'single-page sessions')}
			${metricCard('Known Bots', botSessions.toLocaleString(), `sessions (${botHits.toLocaleString()} hits) left out of every chart`)}
		</div>

		<div class="admin-card">
			<h2 class="admin-section-title">Sessions — ${isCustom ? esc(rangeLabel) : `Last ${activeDays}d`}</h2>
			${dayChart(sessionsByDay, allDates)}
		</div>

		<div class="admin-grid-2">
			<div class="admin-card">
				<h2 class="admin-section-title">Top Pages <span class="admin-section-sub">(${pageviews.length} views)</span></h2>
				${barChart(topPages, pageviews.length)}
			</div>
			<div class="admin-card">
				<h2 class="admin-section-title">Traffic Sources <span class="admin-section-sub">(${totalSources} sessions)</span></h2>
				${barChart(topSources, totalSources)}
			</div>
		</div>

		<div class="admin-grid-2">
			<div class="admin-card">
				<h2 class="admin-section-title">Country</h2>
				<p class="admin-section-desc">Unique sessions by country</p>
				${topCountries.length ? barChart(topCountries, geolocatedSessions) : `<p class="admin-empty">No location data yet</p>`}
			</div>
			<div class="admin-card">
				<h2 class="admin-section-title">New vs Returning Sessions</h2>
				<p class="admin-section-desc">
					${uniqueSessions.toLocaleString()} session${uniqueSessions !== 1 ? 's' : ''} · classified by persistent visitor cookie
					${unknownSessions > 0 ? ` · ${unknownSessions.toLocaleString()} unknown` : ''}
				</p>
				${
					uniqueSessions > 0
						? barChart(
								[
									['New', newSessions],
									['Returning', returningSessions],
									...(unknownSessions > 0 ? ([['Unknown', unknownSessions]] as [string, number][]) : [])
								],
								uniqueSessions
							)
						: `<p class="admin-empty">No session data yet</p>`
				}
			</div>
		</div>

		<div class="admin-card">
			<h2 class="admin-section-title">City / State</h2>
			<p class="admin-section-desc">Unique sessions by visitor location — sourced from Cloudflare's built-in geolocation. ${totalPlace.toLocaleString()} of ${uniqueSessions.toLocaleString()} session${uniqueSessions !== 1 ? 's' : ''} located.</p>
			${topPlaces.length ? barChart(topPlaces, totalPlace) : `<p class="admin-empty">No data yet</p>`}
		</div>

		<div class="admin-grid-4">
			<div class="admin-card">
				<h2 class="admin-section-title">Device Type</h2>
				${totalDevices > 0 ? barChart(Object.entries(deviceCounts).filter(([, v]) => v > 0), totalDevices) : `<p class="admin-empty">No data yet</p>`}
			</div>
			<div class="admin-card">
				<h2 class="admin-section-title">Browser</h2>
				${topBrowsers.length ? barChart(topBrowsers, totalBrowsers) : `<p class="admin-empty">No data yet</p>`}
			</div>
			<div class="admin-card">
				<h2 class="admin-section-title">Operating System</h2>
				${topOS.length ? barChart(topOS, totalOS) : `<p class="admin-empty">No data yet</p>`}
			</div>
			<div class="admin-card">
				<h2 class="admin-section-title">Language</h2>
				${topLangs.length ? barChart(topLangs, totalLangs) : `<p class="admin-empty">No data yet</p>`}
			</div>
		</div>

		<div class="admin-card">
			<h2 class="admin-section-title">Known Bots <span class="admin-section-sub">(${botSessions.toLocaleString()} sessions)</span></h2>
			<p class="admin-section-desc">Sessions left out of every number above, by the signal that flagged them</p>
			${topBotReasons.length ? barChart(topBotReasons, botSessions) : `<p class="admin-empty">No bots in this range</p>`}
		</div>

		<p class="admin-footnote">Known bots are flagged by network, user agent, headless-browser, locale, clock, and self-referral signals and left out of every chart. The Known Bots card counts what was left out.</p>
	</div>
</body>
</html>`;

	return new Response(html, { headers: { 'content-type': 'text/html;charset=UTF-8' } });
}
