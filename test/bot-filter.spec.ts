import { describe, it, expect } from 'vitest';
import { classifyBotHit, classifyBotSession, type BotSessionEvent } from '../src/lib/bot-filter';

describe('classifyBotHit: tz-continent-mismatch', () => {
	it('flags the two real hits that motivated this check (America/New_York clock, European IP)', () => {
		expect(
			classifyBotHit({ timezone: 'America/New_York', country: 'NL', screen: '1920×1080', language: 'en' })
		).toBe('tz-continent-mismatch');
		expect(
			classifyBotHit({ timezone: 'America/New_York', country: 'LV', screen: '1920×1080', language: 'en' })
		).toBe('tz-continent-mismatch');
	});

	it('does not flag a timezone that matches its country', () => {
		expect(classifyBotHit({ timezone: 'America/New_York', country: 'US' })).toBeNull();
		expect(classifyBotHit({ timezone: 'Europe/Amsterdam', country: 'NL' })).toBeNull();
		expect(classifyBotHit({ timezone: 'Asia/Tokyo', country: 'JP' })).toBeNull();
	});

	it('does not flag same-continent mismatches (a real traveler is plausible within a continent)', () => {
		expect(classifyBotHit({ timezone: 'Europe/London', country: 'FR' })).toBeNull();
		expect(classifyBotHit({ timezone: 'America/Chicago', country: 'CA' })).toBeNull();
	});

	it('skips rather than guesses when the country code is unlisted', () => {
		expect(classifyBotHit({ timezone: 'America/New_York', country: 'ZZ' })).toBeNull();
	});

	it('skips rather than guesses when the timezone area is unmapped', () => {
		expect(classifyBotHit({ timezone: 'Arctic/Longyearbyen', country: 'NL' })).toBeNull();
	});

	it('leaves the narrow zh/Singapore check intact', () => {
		expect(classifyBotHit({ language: 'zh-CN', timezone: 'Asia/Singapore', country: 'US' })).toBe(
			'locale-geo-mismatch'
		);
		expect(classifyBotHit({ language: 'zh-CN', timezone: 'Asia/Singapore', country: 'SG' })).toBeNull();
	});
});

describe('classifyBotHit: utc-clock', () => {
	it('flags a clock set to UTC itself', () => {
		expect(classifyBotHit({ timezone: 'UTC', country: 'US' })).toBe('utc-clock');
		expect(classifyBotHit({ timezone: 'Etc/UTC', country: 'CA' })).toBe('utc-clock');
		expect(classifyBotHit({ timezone: 'Etc/GMT' })).toBe('utc-clock');
	});

	it('does not flag real zones that sit at UTC+0', () => {
		expect(classifyBotHit({ timezone: 'Europe/London', country: 'GB' })).toBeNull();
		expect(classifyBotHit({ timezone: 'Atlantic/Reykjavik', country: 'IS' })).toBeNull();
		expect(classifyBotHit({ timezone: 'Etc/GMT+7', country: 'US' })).toBeNull();
	});

	it('flags crawler user agents, cloud ASNs, and headless screens', () => {
		expect(classifyBotHit({ ua: 'Googlebot/2.1 (+http://www.google.com/bot.html)' })).toBe('crawler-ua');
		expect(classifyBotHit({ asOrganization: 'Amazon.com, Inc.' })).toBe('cloud-asn');
		expect(classifyBotHit({ screen: '800×600' })).toBe('headless-screen');
		expect(classifyBotHit({ screen: '0×0' })).toBe('headless-screen');
	});
});

function ev(overrides: Partial<BotSessionEvent>): BotSessionEvent {
	return {
		host: 'pobuda.estate',
		page: '/',
		referrer: null,
		duration: null,
		event_type: 'pageview',
		bot_reason: null,
		screen: '1920×1080',
		language: 'en',
		timezone: 'America/Phoenix',
		country: 'US',
		...overrides
	};
}

describe('classifyBotSession', () => {
	it('flags the self-referred 0s landing seen from 2026-11-06', () => {
		const ref = 'https://pobuda.estate/';
		expect(classifyBotSession([ev({ referrer: ref }), ev({ referrer: ref, duration: 0 })])).toBe('self-referral-bounce');
		// The unload beacon sometimes never arrives.
		expect(classifyBotSession([ev({ referrer: ref })])).toBe('self-referral-bounce');
	});

	it('does not flag a real visitor who arrives from the site and stays', () => {
		const ref = 'https://pobuda.estate/';
		expect(classifyBotSession([ev({ referrer: ref }), ev({ referrer: ref, duration: 70 })])).toBeNull();
	});

	it('does not flag a self-referred session that goes on to another page', () => {
		const ref = 'https://pobuda.estate/';
		expect(
			classifyBotSession([ev({ referrer: ref }), ev({ referrer: ref, duration: 0 }), ev({ page: '/work', referrer: ref })])
		).toBeNull();
	});

	it('does not flag a session referred from elsewhere, or with no referrer', () => {
		expect(classifyBotSession([ev({ referrer: 'https://www.google.com/' }), ev({ duration: 0 })])).toBeNull();
		expect(classifyBotSession([ev({}), ev({ duration: 0 })])).toBeNull();
	});

	it('only looks at the first page view for the referrer', () => {
		expect(
			classifyBotSession([ev({ referrer: 'https://www.google.com/' }), ev({ referrer: 'https://pobuda.estate/', duration: 0 })])
		).toBeNull();
	});

	it('treats www as the same site', () => {
		expect(classifyBotSession([ev({ referrer: 'https://www.pobuda.estate/' })])).toBe('self-referral-bounce');
	});

	it('returns a reason stored at ingestion', () => {
		expect(classifyBotSession([ev({ duration: 300 }), ev({ bot_reason: 'cloud-asn' })])).toBe('cloud-asn');
	});

	it('re-runs the hit checks on stored fields', () => {
		expect(classifyBotSession([ev({ timezone: 'UTC' })])).toBe('utc-clock');
		expect(classifyBotSession([ev({ screen: '800×600' })])).toBe('headless-screen');
	});

	it('leaves an ordinary visit alone', () => {
		expect(
			classifyBotSession([
				ev({ referrer: 'https://google.com/' }),
				ev({ referrer: 'https://google.com/', duration: 36 }),
				ev({ page: '/services', referrer: 'https://pobuda.estate/' })
			])
		).toBeNull();
	});
});
