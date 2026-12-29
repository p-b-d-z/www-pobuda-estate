// Env bindings and vars for the Worker, plus the vars wrangler types cannot
// see (optional Access allowlist / local-only bypass). Declared for both the
// global Env and Cloudflare.Env so Worker code and cloudflare:test see the
// same shape.
interface EnvBindings {
	DB: D1Database;
	RATE_LIMITER: DurableObjectNamespace;
	ASSETS: Fetcher;

	// Cloudflare Access gate on /admin. Not secrets: the AUD is inside every
	// Access token. ACCESS_AUD may be comma-separated (one app per hostname).
	ACCESS_TEAM_DOMAIN?: string;
	ACCESS_AUD?: string;

	// Optional defense-in-depth allowlist, comma-separated emails.
	ADMIN_ALLOWED_EMAILS?: string;

	// Local development only (.dev.vars, never production).
	BYPASS_AUTH?: string;
	DEV_ADMIN_EMAIL?: string;
}

interface Env extends EnvBindings {}

declare namespace Cloudflare {
	interface Env extends EnvBindings {}
}
