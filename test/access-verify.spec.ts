import { describe, it, expect, vi, beforeAll } from 'vitest';
import { verifyAccessJwt, type AccessConfig } from '../src/lib/access';

function b64url(bytes: Uint8Array | string): string {
	const buf = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
	let bin = '';
	for (const b of buf) bin += String.fromCharCode(b);
	return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function signJwt(payload: Record<string, unknown>, privateKey: CryptoKey, kid: string): Promise<string> {
	const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
	const body = b64url(JSON.stringify(payload));
	const signature = await crypto.subtle.sign(
		'RSASSA-PKCS1-v1_5',
		privateKey,
		new TextEncoder().encode(`${header}.${body}`)
	);
	return `${header}.${body}.${b64url(new Uint8Array(signature))}`;
}

const TEAM = 'test-team.cloudflareaccess.com';
const config: AccessConfig = { teamDomain: TEAM, auds: ['aud-one', 'aud-two'] };
let privateKey: CryptoKey;
let jwk: JsonWebKey;

beforeAll(async () => {
	const pair = (await crypto.subtle.generateKey(
		{ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
		true,
		['sign', 'verify']
	)) as CryptoKeyPair;
	privateKey = pair.privateKey;
	const exported = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as unknown as Record<string, unknown>;
	jwk = { ...exported, kid: 'test-kid', alg: 'RS256', use: 'sig' } as unknown as JsonWebKey;
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 }))
	);
});

function basePayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	const now = Math.floor(Date.now() / 1000);
	return {
		iss: `https://${TEAM}`,
		aud: ['aud-one'],
		exp: now + 3600,
		nbf: now - 10,
		email: 'owner@example.com',
		...overrides
	};
}

describe('verifyAccessJwt', () => {
	it('accepts a valid token for either configured audience', async () => {
		expect(await verifyAccessJwt(await signJwt(basePayload(), privateKey, 'test-kid'), config)).toBe(
			'owner@example.com'
		);
		expect(
			await verifyAccessJwt(await signJwt(basePayload({ aud: 'aud-two' }), privateKey, 'test-kid'), config)
		).toBe('owner@example.com');
	});

	it('rejects a token for another audience', async () => {
		expect(
			await verifyAccessJwt(await signJwt(basePayload({ aud: 'other-aud' }), privateKey, 'test-kid'), config)
		).toBeNull();
	});

	it('rejects a wrong issuer', async () => {
		expect(
			await verifyAccessJwt(
				await signJwt(basePayload({ iss: 'https://evil.cloudflareaccess.com' }), privateKey, 'test-kid'),
				config
			)
		).toBeNull();
	});

	it('rejects an expired token and a not-yet-valid token', async () => {
		const now = Math.floor(Date.now() / 1000);
		expect(
			await verifyAccessJwt(await signJwt(basePayload({ exp: now - 600 }), privateKey, 'test-kid'), config)
		).toBeNull();
		expect(
			await verifyAccessJwt(await signJwt(basePayload({ nbf: now + 600 }), privateKey, 'test-kid'), config)
		).toBeNull();
	});

	it('rejects a service token with no email', async () => {
		const payload = basePayload();
		delete payload.email;
		expect(await verifyAccessJwt(await signJwt(payload, privateKey, 'test-kid'), config)).toBeNull();
	});

	it('rejects a forged signature', async () => {
		const token = await signJwt(basePayload(), privateKey, 'test-kid');
		const parts = token.split('.');
		expect(await verifyAccessJwt(`${parts[0]}.${parts[1]}.AAAA`, config)).toBeNull();
	});

	it('rejects garbage without throwing', async () => {
		expect(await verifyAccessJwt('not-a-jwt', config)).toBeNull();
	});
});
