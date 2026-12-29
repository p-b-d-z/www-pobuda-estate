import { describe, it, expect } from 'vitest';
import { getAccessConfig } from '../src/lib/access';
import { getAdminEmail, handleLogout, isAdminEmail, renderLoginPage } from '../src/lib/admin-auth';

const request = (headers: Record<string, string> = {}) =>
	new Request('https://pobuda.estate/admin', { headers });

describe('getAccessConfig', () => {
	it('normalizes the team domain and accepts a single AUD', () => {
		expect(
			getAccessConfig({
				ACCESS_TEAM_DOMAIN: 'https://pbdz.cloudflareaccess.com/',
				ACCESS_AUD: 'abc123'
			})
		).toEqual({ teamDomain: 'pbdz.cloudflareaccess.com', auds: ['abc123'] });
	});

	it('splits comma-separated AUDs for multi-host deployments', () => {
		expect(
			getAccessConfig({
				ACCESS_TEAM_DOMAIN: 'pbdz.cloudflareaccess.com',
				ACCESS_AUD: 'aud-one, aud-two'
			})
		).toEqual({ teamDomain: 'pbdz.cloudflareaccess.com', auds: ['aud-one', 'aud-two'] });
	});

	it('is null unless both settings are present', () => {
		expect(getAccessConfig({ ACCESS_TEAM_DOMAIN: 'pbdz.cloudflareaccess.com' })).toBeNull();
		expect(getAccessConfig({ ACCESS_AUD: 'abc' })).toBeNull();
		expect(getAccessConfig({ ACCESS_TEAM_DOMAIN: 'x', ACCESS_AUD: ' , ' })).toBeNull();
		expect(getAccessConfig(undefined)).toBeNull();
	});
});

describe('isAdminEmail', () => {
	it('allows any verified email when no allowlist is set (Access policy is the gate)', () => {
		expect(isAdminEmail('anyone@example.com', {})).toBe(true);
		expect(isAdminEmail(null, {})).toBe(false);
	});

	it('checks the allowlist case-insensitively when set', () => {
		const env = { ADMIN_ALLOWED_EMAILS: 'Joe@pbdz.xyz, pobudz@gmail.com' };
		expect(isAdminEmail('joe@pbdz.xyz', env)).toBe(true);
		expect(isAdminEmail('POBUDZ@GMAIL.COM', env)).toBe(true);
		expect(isAdminEmail('someone@else.com', env)).toBe(false);
	});

	it('rejects missing identity even with no allowlist', () => {
		expect(isAdminEmail(null, { ADMIN_ALLOWED_EMAILS: '' })).toBe(false);
	});
});

describe('getAdminEmail', () => {
	const baseEnv = { BYPASS_AUTH: undefined, ACCESS_TEAM_DOMAIN: undefined, ACCESS_AUD: undefined } as unknown as Env;

	it('returns null without Access config or bypass', async () => {
		expect(await getAdminEmail(request(), baseEnv)).toBeNull();
	});

	it('returns null for an invalid Access token when Access is configured', async () => {
		const env = {
			...baseEnv,
			ACCESS_TEAM_DOMAIN: 'pbdz.cloudflareaccess.com',
			ACCESS_AUD: 'aud-one'
		} as unknown as Env;
		expect(await getAdminEmail(request({ 'Cf-Access-Jwt-Assertion': 'garbage' }), env)).toBeNull();
	});

	it('opens as the dev email only when BYPASS_AUTH is exactly true', async () => {
		expect(await getAdminEmail(request(), { ...baseEnv, BYPASS_AUTH: 'true' } as Env)).toBe('dev@localhost');
		expect(await getAdminEmail(request(), { ...baseEnv, BYPASS_AUTH: 'TRUE' } as Env)).toBeNull();
		expect(await getAdminEmail(request(), { ...baseEnv, BYPASS_AUTH: 'false' } as Env)).toBeNull();
	});

	it('checks the dev email against the allowlist too', async () => {
		const env = {
			...baseEnv,
			BYPASS_AUTH: 'true',
			DEV_ADMIN_EMAIL: 'Owner@Example.com',
			ADMIN_ALLOWED_EMAILS: 'owner@example.com'
		} as unknown as Env;
		expect(await getAdminEmail(request(), env)).toBe('owner@example.com');
		expect(
			await getAdminEmail(request(), { ...env, ADMIN_ALLOWED_EMAILS: 'someone@else.com' })
		).toBeNull();
	});
});

describe('login page and logout', () => {
	it('404s the login page when Access trust is not configured', () => {
		const env = { ACCESS_TEAM_DOMAIN: 'pbdz.cloudflareaccess.com' } as unknown as Env;
		expect(renderLoginPage(env).status).toBe(404);
	});

	it('renders the login page and sends logout through Access when configured', async () => {
		const env = {
			ACCESS_TEAM_DOMAIN: 'pbdz.cloudflareaccess.com',
			ACCESS_AUD: 'aud-one'
		} as unknown as Env;
		expect(renderLoginPage(env).status).toBe(200);
		expect(handleLogout(env).headers.get('location')).toBe('/cdn-cgi/access/logout');
		expect(handleLogout({} as Env).headers.get('location')).toBe('/');
	});
});
