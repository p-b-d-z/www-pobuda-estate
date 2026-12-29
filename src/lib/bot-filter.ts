/**
 * Bot / crawler / datacenter traffic classifier for analytics.
 *
 * `classifyBotHit` flags a hit from its request/user-agent signals; a hit it
 * flags is stored with its reason in `analytics_events.bot_reason` (see
 * track.ts) rather than dropped, so the dashboard can count known bots while
 * leaving them out of every chart. `classifyBotSession` adds the
 * signals that need a whole session to see, and runs when the dashboard
 * reads the data, so it also applies to rows stored before it existed.
 *
 * Classification is by NETWORK (Cloudflare's `asOrganization`, the AS owner
 * behind the visitor's IP), not geography — a residential visitor reads their
 * ISP name (Cox, Comcast, Xfinity); a scraper/crawler on cloud infrastructure
 * reads a cloud/hosting provider name regardless of which country it's
 * routed through. Three independent signals, OR'd — any one match is enough.
 * They degrade gracefully: if Cloudflare doesn't populate `asOrganization`,
 * the UA / screen checks still catch the known patterns.
 */

const BOT_UA_RE =
	/bot\b|crawl|spider|slurp|bingpreview|facebookexternalhit|facebot|embedly|quora|pinterest|redditbot|whatsapp|telegrambot|discordbot|slackbot|twitterbot|linkedinbot|applebot|petalbot|yandex|duckduckbot|headlesschrome|lighthouse|pagespeed|gtmetrix|pingdom|uptimerobot|monitor(?:ing)?|ahrefs|semrush|mj12|dotbot|curl|wget|python-requests|httpclient|axios|node-fetch|go-http-client|java\/|okhttp|github-camo|github-hookshot/i;

// `github` is its own entry, not folded into an existing one: GitHub runs its
// own autonomous system (AS36459, "GITHUB") distinct from Microsoft's
// corporate ASN despite the 2018 acquisition, so `microsoft`/`azure` above
// does not catch it. Traffic here is GitHub Actions runners, GitHub's own
// infrastructure (link/image proxying, webhook delivery), or anything else
// running on GitHub-owned IP space -- never a human visitor.
const CLOUD_ASN_RE =
	/amazon|\baws\b|microsoft|azure|google[ -]cloud|\bgcp\b|\bovh\b|ovhcloud|hetzner|digitalocean|\blinode\b|vultr|choopa|akamai|fastly|oracle\b|alibaba|aliyun|tencent|leaseweb|contabo|scaleway|\bm247\b|datacamp|cogent|gcore|\bupcloud\b|ionos|godaddy|namecheap|hostinger|hostwinds|psychz|quadranet|colo(?:cation)?|datacent|data[ -]?cent(?:er|re)|hosting|\bhost\b|\bservers?\b|\bgithub\b/i;

/**
 * Headless-browser viewport fingerprints. Real displays report CSS dimensions
 * from ~360×640 (phones) up to ~3840 (4K/ultrawide); treated as non-human: the
 * exact 800×600 Puppeteer default, and any "absurd" dimension — ≥10000px (no
 * real display; 16384 is the 2^14 GPU max-texture size headless Chrome often
 * reports as the screen size) or ≤0 (0×0 headless).
 */
function isHeadlessScreen(screen: string): boolean {
	if (screen === '800×600' || screen === '800x600') return true;
	const m = /^(\d+)\s*[×x]\s*(\d+)$/.exec(screen);
	if (!m) return false;
	const w = Number(m[1]);
	const h = Number(m[2]);
	return w >= 10000 || h >= 10000 || w <= 0 || h <= 0;
}

/**
 * Countries where a `zh` (Chinese) browser language + `Asia/Singapore` system
 * timezone is a plausible pairing for a real visitor. Anywhere else, this
 * exact combination is a tell of a scraping environment whose locale stays
 * pinned to wherever the script runs while the source IP is rotated through
 * unrelated countries via residential/mobile proxies.
 */
const PLAUSIBLE_ZH_SINGAPORE_COUNTRIES = new Set(['CN', 'SG', 'MY', 'HK', 'TW', 'MO']);

function isLocaleGeoMismatch(language: string, timezone: string, country: string): boolean {
	if (timezone !== 'Asia/Singapore' || !language.toLowerCase().startsWith('zh')) return false;
	return !PLAUSIBLE_ZH_SINGAPORE_COUNTRIES.has(country.toUpperCase());
}

/**
 * ISO 3166-1 alpha-2 country code -> continent, for the general timezone
 * check below. Deliberately uses full continent names as values, not 2-letter
 * codes -- several real ISO country codes (AF Afghanistan, AS American Samoa,
 * NA Namibia, SA Saudi Arabia) are themselves plausible continent
 * abbreviations, and a same-string collision between a country-code key and
 * a continent-code value is exactly the kind of bug that survives review
 * because it *looks* right. Coverage favors countries plausible as real site
 * traffic; an unlisted code just skips the check below rather than guessing.
 */
const COUNTRY_CONTINENT: Record<string, string> = {
	US: 'north-america', CA: 'north-america', MX: 'north-america', GT: 'north-america', BZ: 'north-america',
	SV: 'north-america', HN: 'north-america', NI: 'north-america', CR: 'north-america', PA: 'north-america',
	CU: 'north-america', JM: 'north-america', HT: 'north-america', DO: 'north-america', BS: 'north-america',
	BB: 'north-america', TT: 'north-america', PR: 'north-america', GL: 'north-america',
	BR: 'south-america', AR: 'south-america', CL: 'south-america', PE: 'south-america', CO: 'south-america',
	VE: 'south-america', EC: 'south-america', BO: 'south-america', PY: 'south-america', UY: 'south-america',
	GY: 'south-america', SR: 'south-america',
	GB: 'europe', IE: 'europe', FR: 'europe', DE: 'europe', ES: 'europe', PT: 'europe', IT: 'europe',
	NL: 'europe', BE: 'europe', LU: 'europe', CH: 'europe', AT: 'europe', DK: 'europe', SE: 'europe',
	NO: 'europe', FI: 'europe', IS: 'europe', PL: 'europe', CZ: 'europe', SK: 'europe', HU: 'europe',
	RO: 'europe', BG: 'europe', GR: 'europe', HR: 'europe', SI: 'europe', RS: 'europe', BA: 'europe',
	ME: 'europe', MK: 'europe', AL: 'europe', XK: 'europe', EE: 'europe', LV: 'europe', LT: 'europe',
	BY: 'europe', UA: 'europe', MD: 'europe', RU: 'europe', MT: 'europe', CY: 'europe', AD: 'europe',
	MC: 'europe', LI: 'europe', SM: 'europe', VA: 'europe',
	NG: 'africa', EG: 'africa', ZA: 'africa', KE: 'africa', GH: 'africa', ET: 'africa', TZ: 'africa',
	UG: 'africa', DZ: 'africa', MA: 'africa', TN: 'africa', LY: 'africa', SD: 'africa', SS: 'africa',
	CM: 'africa', CI: 'africa', SN: 'africa', ML: 'africa', NE: 'africa', TD: 'africa', SO: 'africa',
	RW: 'africa', BI: 'africa', ZM: 'africa', ZW: 'africa', MW: 'africa', MZ: 'africa', AO: 'africa',
	NA: 'africa', BW: 'africa', GA: 'africa', CG: 'africa', CD: 'africa', GQ: 'africa', GN: 'africa',
	GW: 'africa', GM: 'africa', SL: 'africa', LR: 'africa', BF: 'africa', TG: 'africa', BJ: 'africa',
	MR: 'africa', DJ: 'africa', ER: 'africa', CV: 'africa', ST: 'africa', SC: 'africa', MU: 'africa',
	KM: 'africa', MG: 'africa',
	CN: 'asia', JP: 'asia', KR: 'asia', KP: 'asia', IN: 'asia', PK: 'asia', BD: 'asia', LK: 'asia',
	NP: 'asia', BT: 'asia', MV: 'asia', ID: 'asia', MY: 'asia', SG: 'asia', TH: 'asia', VN: 'asia',
	PH: 'asia', MM: 'asia', KH: 'asia', LA: 'asia', BN: 'asia', TL: 'asia', MN: 'asia', TW: 'asia',
	HK: 'asia', MO: 'asia', AE: 'asia', SA: 'asia', IQ: 'asia', IR: 'asia', IL: 'asia', JO: 'asia',
	LB: 'asia', SY: 'asia', YE: 'asia', OM: 'asia', QA: 'asia', KW: 'asia', BH: 'asia', TR: 'asia',
	AM: 'asia', AZ: 'asia', GE: 'asia', KZ: 'asia', UZ: 'asia', TM: 'asia', TJ: 'asia', KG: 'asia',
	AF: 'asia',
	AU: 'oceania', NZ: 'oceania', FJ: 'oceania', PG: 'oceania', SB: 'oceania', VU: 'oceania',
	WS: 'oceania', TO: 'oceania', KI: 'oceania', FM: 'oceania', PW: 'oceania', MH: 'oceania',
	NC: 'oceania', PF: 'oceania', GU: 'oceania', AS: 'oceania',
};

/**
 * IANA timezone names are prefixed by an area ("America/New_York",
 * "Europe/Riga"). This maps each area to the continent(s) a real visitor
 * in that timezone could plausibly be geolocated in -- "Atlantic" and
 * "Indian" legitimately span several continents' coastlines, so those stay
 * permissive; the rest are exact.
 */
const TZ_AREA_TO_CONTINENTS: Record<string, Set<string>> = {
	America: new Set(['north-america', 'south-america']),
	Europe: new Set(['europe']),
	Africa: new Set(['africa']),
	Asia: new Set(['asia']),
	Australia: new Set(['oceania']),
	Pacific: new Set(['oceania', 'asia', 'north-america']),
	Indian: new Set(['asia', 'africa', 'oceania']),
	Atlantic: new Set(['europe', 'africa', 'north-america', 'south-america']),
	Antarctica: new Set(['oceania']),
};

/**
 * General version of the check above: does the visitor's OS timezone belong
 * to a continent that's even plausible for their geolocated country? A real
 * visitor's system clock almost always matches where they actually are; a
 * scripted client's fixed environment (clock, screen) staying constant while
 * its source IP rotates across unrelated countries is exactly the pattern
 * that surfaced two hits in a real site's analytics -- identical
 * fingerprint (Chrome/Windows/1920x1080/America/New_York), one from
 * Lelystad NL and one from Riga LV, two days apart, both single-pageview
 * bounces with no referrer. Neither the zh/Singapore check above nor any
 * other existing signal would have caught either one.
 */
function isTimezoneContinentMismatch(timezone: string, country: string): boolean {
	const area = timezone.split('/')[0];
	const allowed = TZ_AREA_TO_CONTINENTS[area];
	if (!allowed) return false; // unmapped area (Etc/UTC, etc.) -- not a signal either way
	const continent = COUNTRY_CONTINENT[country.toUpperCase()];
	if (!continent) return false; // unlisted country code -- skip rather than guess
	return !allowed.has(continent);
}

/**
 * Classify an analytics hit as bot traffic. Returns a short label describing
 * which signal fired (useful for logging), or `null` for a real visitor.
 */
export function classifyBotHit(input: {
	ua?: string | null;
	asOrganization?: string | null;
	screen?: string | null;
	language?: string | null;
	timezone?: string | null;
	country?: string | null;
}): string | null {
	const ua = input.ua ?? '';
	const asOrg = input.asOrganization ?? '';
	const screen = (input.screen ?? '').trim();
	const language = input.language ?? '';
	const timezone = input.timezone ?? '';
	const country = input.country ?? '';

	if (ua && BOT_UA_RE.test(ua)) return 'crawler-ua';
	if (asOrg && CLOUD_ASN_RE.test(asOrg)) return 'cloud-asn';
	if (screen && isHeadlessScreen(screen)) return 'headless-screen';
	if (language && timezone && country && isLocaleGeoMismatch(language, timezone, country)) return 'locale-geo-mismatch';
	if (timezone && country && isTimezoneContinentMismatch(timezone, country)) return 'tz-continent-mismatch';
	if (timezone && isUtcClock(timezone)) return 'utc-clock';
	return null;
}

/**
 * A system clock set to UTC itself. Consumer devices are set to a local zone
 * (even Iceland and the UK report Atlantic/Reykjavik and Europe/London);
 * headless browsers on cloud servers default to UTC. Every UTC hit in the
 * production data (2026-11-12) came from a datacenter town -- Council Bluffs,
 * Beauharnois, Dallas with a 1024x1024 screen.
 */
function isUtcClock(timezone: string): boolean {
	return /^(?:Etc\/)?(?:UTC|UCT|GMT|Universal|Zulu)$/i.test(timezone);
}

/** The stored fields of one analytics row that session classification reads. */
export type BotSessionEvent = {
	host: string | null;
	page: string | null;
	referrer: string | null;
	duration: number | null;
	event_type: string;
	bot_reason?: string | null;
	screen: string | null;
	language: string | null;
	timezone: string | null;
	country: string | null;
};

/** Longest a self-referred landing can last and still count as a bot. */
const SELF_REFERRAL_MAX_SECONDS = 1;

/**
 * Classify a whole session (its events in insertion order). Returns the
 * reason it is a bot, or null for a real visitor. Checks, in order:
 *
 * 1. Any event already flagged at ingestion (`bot_reason`).
 * 2. `classifyBotHit` re-run on the stored fields, so rows stored before a
 *    signal was added are still caught. The user agent and network aren't
 *    stored, so those two signals only ever apply at ingestion.
 * 3. Self-referred bounce: the session's first page view names this site as
 *    its referrer, it never leaves that one page, and it lasts no more than a
 *    second. A real first visit can't be referred by the site it is landing
 *    on, apart from a link opened in a new tab, and a person would stay
 *    longer than a second. From 2026-11-06 a scripted client sent 74 of
 *    these to one site, every one on `/` and stamped with a timezone
 *    that rarely matched its city.
 */
export function classifyBotSession(events: BotSessionEvent[]): string | null {
	for (const e of events) {
		if (e.bot_reason) return e.bot_reason;
	}
	for (const e of events) {
		const reason = classifyBotHit({
			screen: e.screen,
			language: e.language,
			timezone: e.timezone,
			country: e.country
		});
		if (reason) return reason;
	}

	const pageviews = events.filter((e) => e.event_type === 'pageview');
	const first = pageviews[0];
	if (first?.referrer && first.host) {
		let referrerHost: string | null = null;
		try {
			referrerHost = new URL(first.referrer).hostname;
		} catch {
			referrerHost = null;
		}
		const bare = (h: string) => h.replace(/^www\./, '').toLowerCase();
		const pages = new Set(pageviews.map((e) => e.page));
		const longest = Math.max(0, ...pageviews.map((e) => e.duration ?? 0));
		if (referrerHost && bare(referrerHost) === bare(first.host) && pages.size === 1 && longest <= SELF_REFERRAL_MAX_SECONDS) {
			return 'self-referral-bounce';
		}
	}
	return null;
}

/** Plain-English label for each reason, for the dashboard. */
export const BOT_REASON_LABELS: Record<string, string> = {
	'crawler-ua': 'Crawler user agent',
	'cloud-asn': 'Cloud / datacenter network',
	'headless-screen': 'Headless browser screen',
	'locale-geo-mismatch': 'Locale doesn\u2019t match location',
	'tz-continent-mismatch': 'Timezone doesn\u2019t match country',
	'utc-clock': 'Clock set to UTC',
	'self-referral-bounce': 'Self-referred 0s landing'
};
