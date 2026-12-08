// Vercel serverless entry for the SENTINEL API. Vercel serves the built frontend
// (apps/web/dist) from its CDN; vercel.json rewrites every /api/* request here.
// The Express app is built once per function instance and reused across requests.

const env = process.env;

// Safe defaults for a public competition demo. Anything set in the Vercel project's
// Environment Variables wins over these.
env.NODE_ENV ??= "production";
env.TRUST_PROXY ??= "1";
if (!env.ADMIN_API_TOKEN) env.PUBLIC_DEMO_MODE ??= "true";
if (!env.DB_ADAPTER) {
  const hasRedis = Boolean(
    (env.REDIS_REST_URL ?? env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL) &&
      (env.REDIS_REST_TOKEN ?? env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN),
  );
  // With a connected Upstash store, every instance shares one state. Without it, each
  // instance keeps its own in-memory demo state.
  env.DB_ADAPTER = hasRedis ? "redis" : "memory";
}

let ready;

function getApp() {
  ready ??= import("../apps/server/dist/app.js")
    .then(({ buildApp }) => buildApp({ serveWeb: false }))
    .then(({ app }) => app)
    .catch((err) => {
      ready = undefined; // let the next request retry (for example after a store hiccup)
      throw err;
    });
  return ready;
}

export default async function handler(req, res) {
  let app;
  try {
    app = await getApp();
  } catch (err) {
    // Startup/config errors carry no secrets; log the message only.
    console.error(`[sentinel] startup failed: ${err instanceof Error ? err.message : String(err)}`);
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({ error: { code: "SERVICE_UNAVAILABLE", message: "Service is starting or misconfigured" } }),
    );
    return;
  }
  stripRewriteQuery(req);
  return app(req, res);
}

/**
 * The vercel.json rewrite (/api/:path* → this file) can append the captured segment as a
 * `?path=` query parameter. No SENTINEL route uses `path`, and strict query schemas would
 * reject it, so drop it before Express sees the request. req.url keeps the original path.
 */
function stripRewriteQuery(req) {
  const q = req.url.indexOf("?");
  if (q < 0) return;
  const params = new URLSearchParams(req.url.slice(q + 1));
  if (!params.has("path")) return;
  params.delete("path");
  const rest = params.toString();
  req.url = req.url.slice(0, q) + (rest ? `?${rest}` : "");
}
