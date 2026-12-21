// VoxChat TURN credential broker for Cloudflare Calls.
// Deploy as a Cloudflare Worker. Store CF_TURN_KEY_SECRET, CF_TURN_KEY_ID,
// and FIREBASE_WEB_API_KEY as Worker secrets/vars; never commit them.
const ALLOWED_ORIGIN = "https://eshiogiamhedaniel-gif.github.io";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/turn-credentials") {
      return new Response("Not found", { status: 404 });
    }
    const origin = request.headers.get("Origin") || "";
    if (origin !== ALLOWED_ORIGIN) {
      return new Response("Forbidden", { status: 403 });
    }
    const headers = {
      "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Vary": "Origin"
    };
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== "GET") {
      return new Response("Method not allowed", { status: 405, headers });
    }
    if (!env.CF_TURN_KEY_SECRET || !env.CF_TURN_KEY_ID || !env.FIREBASE_WEB_API_KEY) {
      return Response.json({ error: "TURN service is not configured" }, { status: 503, headers });
    }
    // CORS is not authentication: require a valid signed-in VoxChat Firebase user.
    const authHeader = request.headers.get("Authorization") || "";
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!idToken) return Response.json({ error: "Sign in to VoxChat first" }, { status: 401, headers });
    try {
      const identityResponse = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(env.FIREBASE_WEB_API_KEY)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken })
        }
      );
      if (!identityResponse.ok) {
        return Response.json({ error: "VoxChat sign-in expired. Sign in again." }, { status: 401, headers });
      }
      const identity = await identityResponse.json();
      if (!identity.users || identity.users.length !== 1) {
        return Response.json({ error: "VoxChat account could not be verified" }, { status: 401, headers });
      }

      const upstream = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.CF_TURN_KEY_ID)}/credentials/generate-ice-servers`,
        {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${env.CF_TURN_KEY_SECRET}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ ttl: 86400 })
        }
      );
      const body = await upstream.text();
      if (!upstream.ok) {
        return new Response(JSON.stringify({ error: "TURN provider rejected the request" }), {
          status: 502, headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" }
        });
      }
      const data = JSON.parse(body);
      if (!Array.isArray(data.iceServers) || !data.iceServers.length) {
        return Response.json({ error: "TURN provider returned no ICE servers" }, { status: 502, headers });
      }
      return Response.json({ iceServers: data.iceServers }, {
        headers: { ...headers, "Cache-Control": "no-store" }
      });
    } catch (error) {
      return Response.json({ error: "Unable to obtain TURN credentials" }, { status: 502, headers });
    }
  }
};
