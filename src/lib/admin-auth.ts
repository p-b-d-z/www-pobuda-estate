/**
 * /admin gate for an Access-only deployment.
 *
 * Cloudflare Access stops people who are not allowed at the edge, and the
 * Worker verifies the Access JWT again (access.ts). An optional allowlist
 * (ADMIN_ALLOWED_EMAILS) is checked on every request so removing someone takes
 * effect immediately. When the allowlist is unset, the Access policy is the
 * only gate.
 *
 * Local development: BYPASS_AUTH=true in .dev.vars (ignored by git) lets
 * /admin open as DEV_ADMIN_EMAIL. Never put BYPASS_AUTH in wrangler vars or
 * production secrets.
 */

import { getAccessConfig, getAccessEmail } from './access';

export function allowedEmails(env: { ADMIN_ALLOWED_EMAILS?: string } | undefined): Set<string> {
	return new Set(
		(env?.ADMIN_ALLOWED_EMAILS ?? '')
			.split(',')
			.map((e) => e.trim().toLowerCase())
			.filter(Boolean)
	);
}

/**
 * Pure allowlist rule. An empty allowlist means the Access policy is the gate,
 * so any verified Access email is allowed.
 */
export function isAdminEmail(
	email: string | null,
	env: { ADMIN_ALLOWED_EMAILS?: string } | undefined
): boolean {
	if (!email) return false;
	const allowed = allowedEmails(env);
	if (allowed.size === 0) return true;
	return allowed.has(email.toLowerCase());
}

/**
 * The signed-in admin's email, or null when the request is not allowed.
 */
export async function getAdminEmail(
	request: Request,
	env: Env & {
		ACCESS_TEAM_DOMAIN?: string;
		ACCESS_AUD?: string;
		ADMIN_ALLOWED_EMAILS?: string;
		BYPASS_AUTH?: string;
		DEV_ADMIN_EMAIL?: string;
	}
): Promise<string | null> {
	const accessEmail = await getAccessEmail(request, env);
	if (accessEmail) {
		const email = accessEmail.toLowerCase();
		return isAdminEmail(email, env) ? email : null;
	}

	// Local development only — see the file header.
	if (env.BYPASS_AUTH === 'true') {
		const email = (env.DEV_ADMIN_EMAIL || 'dev@localhost').toLowerCase();
		return isAdminEmail(email, env) ? email : null;
	}

	return null;
}

/** Tiny login page shown when Access trust is configured but no identity arrived. */
export function renderLoginPage(env: Env): Response {
	const config = getAccessConfig(env);
	if (!config) {
		return new Response('Not found', { status: 404 });
	}
	const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="robots" content="noindex, nofollow" />
<title>Admin sign-in</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0b0907; color: #f2eae0; font-family: "Hanken Grotesk Variable", ui-sans-serif, system-ui, sans-serif; }
  .card { max-width: 380px; padding: 32px; text-align: center; background: #141110; border: 1px solid #2a221d; border-radius: 4px; }
  h1 { font-family: "Fraunces Variable", Georgia, serif; font-weight: 400; font-size: 24px; margin: 0 0 8px; }
  p { margin: 0; color: #9a8f84; font-size: 14px; line-height: 1.6; }
  a { display: inline-block; margin-top: 20px; padding: 10px 18px; border-radius: 2px; background: #b87333; color: #0b0907; text-decoration: none; font-weight: 600; font-size: 14px; }
  a:hover { background: #e0a15e; }
</style>
</head>
<body>
  <div class="card">
    <h1>Traffic dashboard</h1>
    <p>This dashboard is protected by Cloudflare Access. Sign in through Access to continue.</p>
    <a href="/admin">Continue to sign in</a>
  </div>
</body>
</html>`;
	return new Response(html, { headers: { 'content-type': 'text/html;charset=UTF-8' } });
}

/** GET /admin/logout — end the Access session, not just a local cookie. */
export function handleLogout(env: Env): Response {
	const location = getAccessConfig(env) ? '/cdn-cgi/access/logout' : '/';
	return new Response(null, { status: 302, headers: { location } });
}
