/**
 * Worker wrapper around the Astro static build.
 *
 * /api/track, /admin and /track.js* are handled here; every other request
 * falls through to the ASSETS binding (the built site in dist/, including the
 * public/track.js beacon).
 *
 * *track.js itself is served by the ASSETS binding, not by this file.
 */

import { handleTrack, handleTrackOptOut } from "./lib/track";
import { getAdminEmail, handleLogout, renderLoginPage } from "./lib/admin-auth";
import { renderDashboard } from "./lib/dashboard";

export { RateLimiter } from "./lib/rate-limiter";

const ADMIN_HEADERS = {
  "content-type": "text/html;charset=UTF-8",
  "cache-control": "no-store",
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/track") {
      if (request.method === "POST") {
        return handleTrack(request as Request<unknown, IncomingRequestCfProperties>, env);
      }
      if (request.method === "GET" && url.searchParams.get("optout") === "1") {
        return handleTrackOptOut();
      }
      return new Response("Not Found", { status: 404 });
    }

    if (url.pathname === "/admin/login") {
      if (await getAdminEmail(request, env)) {
        return new Response(null, { status: 302, headers: { location: "/admin" } });
      }
      return renderLoginPage(env);
    }

    if (url.pathname === "/admin/logout") {
      return handleLogout(env);
    }

    if (url.pathname === "/admin") {
      const email = await getAdminEmail(request, env);
      if (!email) {
        return new Response(null, { status: 302, headers: { location: "/admin/login" } });
      }
      const response = await renderDashboard(request, env, email);
      const headers = new Headers(response.headers);
      for (const [k, v] of Object.entries(ADMIN_HEADERS)) headers.set(k, v);
      return new Response(response.body, { status: response.status, headers });
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
