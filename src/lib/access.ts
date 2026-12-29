/**
 * Trust a Cloudflare Access login on /admin.
 *
 * /admin* sits behind a Cloudflare Access application, so the person has
 * already signed in through Access before reaching the Worker. Access adds a
 * signed JWT to every request it lets through (`Cf-Access-Jwt-Assertion`). If
 * it verifies against the team's published keys and is for this application's
 * audience, its email is a proven identity.
 *
 * Opt-in: nothing here runs unless both ACCESS_TEAM_DOMAIN and ACCESS_AUD are
 * set. The header is never trusted on its presence alone: signature, issuer,
 * audience and expiry are all checked.
 *
 * ACCESS_AUD may hold one AUD or a comma-separated list. One Worker serving
 * several hostnames has a separate Access application (and therefore a
 * separate AUD) per hostname; listing all of them here lets the same Worker
 * verify whichever host the request came through.
 */

const ACCESS_JWT_HEADER = 'cf-access-jwt-assertion';
const KEYS_CACHE_MS = 10 * 60 * 1000;
const CLOCK_SKEW_SECONDS = 60;

interface AccessJwk {
	kid: string;
	kty: string;
	n: string;
	e: string;
}

export interface AccessConfig {
	teamDomain: string;
	auds: string[];
}

let keyCache: { teamDomain: string; keys: AccessJwk[]; fetchedAt: number } | null = null;

/**
 * Read the Access settings from env, or null when Access trust is not enabled.
 * Accepts the team domain with or without `https://` and a trailing slash.
 */
export function getAccessConfig(
	env: { ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string } | undefined
): AccessConfig | null {
	const rawDomain = env?.ACCESS_TEAM_DOMAIN?.trim();
	const rawAuds = env?.ACCESS_AUD?.trim();
	if (!rawDomain || !rawAuds) {
		return null;
	}
	const teamDomain = rawDomain.replace(/^https?:\/\//, '').replace(/\/+$/, '');
	const auds = rawAuds
		.split(/[,\s]+/)
		.map((a) => a.trim())
		.filter(Boolean);
	if (!auds.length) {
		return null;
	}
	return { teamDomain, auds };
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
	const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
	const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
	const binary = atob(padded);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

function decodeJson(segment: string): Record<string, unknown> {
	return JSON.parse(new TextDecoder().decode(base64UrlToBytes(segment)));
}

async function getSigningKeys(teamDomain: string, forceRefresh: boolean): Promise<AccessJwk[]> {
	const fresh =
		keyCache &&
		keyCache.teamDomain === teamDomain &&
		Date.now() - keyCache.fetchedAt < KEYS_CACHE_MS;
	if (fresh && !forceRefresh) {
		return keyCache!.keys;
	}

	const response = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`);
	if (!response.ok) {
		throw new Error(`Access certs request failed: ${response.status}`);
	}
	const body = (await response.json()) as { keys?: AccessJwk[] };
	const keys = Array.isArray(body.keys) ? body.keys : [];
	keyCache = { teamDomain, keys, fetchedAt: Date.now() };
	return keys;
}

/**
 * Verify an Access JWT and return the authenticated email, or null if the
 * token is invalid for any reason. Never throws for a bad token; a failure to
 * fetch the signing keys is also treated as "not verified".
 */
export async function verifyAccessJwt(token: string, config: AccessConfig): Promise<string | null> {
	try {
		const parts = token.split('.');
		if (parts.length !== 3) {
			return null;
		}
		const [headerSegment, payloadSegment, signatureSegment] = parts;

		const header = decodeJson(headerSegment);
		if (header.alg !== 'RS256' || typeof header.kid !== 'string') {
			return null;
		}

		// Keys rotate; on an unknown kid refetch once before giving up.
		let keys = await getSigningKeys(config.teamDomain, false);
		let jwk = keys.find((k) => k.kid === header.kid);
		if (!jwk) {
			keys = await getSigningKeys(config.teamDomain, true);
			jwk = keys.find((k) => k.kid === header.kid);
		}
		if (!jwk || jwk.kty !== 'RSA') {
			return null;
		}

		const key = await crypto.subtle.importKey(
			'jwk',
			{ kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
			{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
			false,
			['verify']
		);
		const valid = await crypto.subtle.verify(
			'RSASSA-PKCS1-v1_5',
			key,
			base64UrlToBytes(signatureSegment),
			new TextEncoder().encode(`${headerSegment}.${payloadSegment}`)
		);
		if (!valid) {
			return null;
		}

		const payload = decodeJson(payloadSegment);
		const now = Math.floor(Date.now() / 1000);

		if (payload.iss !== `https://${config.teamDomain}`) {
			return null;
		}
		const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
		if (!audiences.some((a) => typeof a === 'string' && config.auds.includes(a))) {
			return null;
		}
		if (typeof payload.exp !== 'number' || payload.exp + CLOCK_SKEW_SECONDS < now) {
			return null;
		}
		if (typeof payload.nbf === 'number' && payload.nbf - CLOCK_SKEW_SECONDS > now) {
			return null;
		}
		// Service tokens carry no email; only a person's login counts.
		if (typeof payload.email !== 'string' || payload.email.length === 0) {
			return null;
		}

		return payload.email;
	} catch {
		return null;
	}
}

/**
 * The verified Access email on this request, or null when Access trust is off,
 * the header is missing, or the token does not verify.
 */
export async function getAccessEmail(
	request: Request,
	env: { ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string } | undefined
): Promise<string | null> {
	const config = getAccessConfig(env);
	if (!config) {
		return null;
	}
	const token = request.headers.get(ACCESS_JWT_HEADER);
	if (!token) {
		return null;
	}
	return verifyAccessJwt(token, config);
}
