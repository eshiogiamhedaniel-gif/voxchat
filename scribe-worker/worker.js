// VoxChat Scribe token broker. Keep ELEVENLABS_API_KEY in Worker secrets.
const ALLOWED_ORIGIN = "https://eshiogiamhedaniel-gif.github.io";

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const headers = {
      "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Vary": "Origin",
      "Cache-Control": "no-store"
    };
    if (origin !== ALLOWED_ORIGIN) return new Response("Forbidden", { status: 403 });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const url = new URL(request.url);
    if (url.pathname !== "/scribe-token") return new Response("Not found", { status: 404, headers });
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers });
    if (!env.ELEVENLABS_API_KEY || !env.FIREBASE_WEB_API_KEY) {
      return Response.json({ error: "Scribe service is not configured on the server." }, { status: 503, headers });
    }

    const authHeader = request.headers.get("Authorization") || "";
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!idToken) return Response.json({ error: "Sign in to VoxChat first." }, { status: 401, headers });

    try {
      // Verify the Firebase ID token with Firebase Authentication before issuing a Scribe token.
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
        return Response.json({ error: "VoxChat account could not be verified." }, { status: 401, headers });
      }

      const upstream = await fetch(
        "https://api.elevenlabs.io/v1/single-use-token/realtime_scribe?max_session_duration_seconds=7200",
        { method: "POST", headers: { "xi-api-key": env.ELEVENLABS_API_KEY } }
      );
      const body = await upstream.text();
      if (!upstream.ok) {
        return Response.json({ error: "ElevenLabs could not issue a transcription session token." }, { status: 502, headers });
      }
      const data = JSON.parse(body);
      if (!data.token) return Response.json({ error: "ElevenLabs returned no session token." }, { status: 502, headers });
      return Response.json({ token: data.token }, { headers });
    } catch (error) {
      return Response.json({ error: "Unable to start the transcription service." }, { status: 502, headers });
    }
  }
};
