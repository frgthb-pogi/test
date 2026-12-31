const http = require("node:http");

const SEARCH_URL = "https://api.cloudinary.com/v1_1";
const SEARCH_EXPRESSION = "resource_type:video AND tags=tropadrop";
const CACHE_MS = 15_000;

function createServer({ environment = process.env, fetchImpl = fetch } = {}) {
  let cachedVideos;
  let cacheExpiresAt = 0;
  let pendingSearch;

  return http.createServer(async (request, response) => {
    const origin = request.headers.origin;
    const allowedOrigin = environment.ALLOWED_ORIGIN;
    if (origin && origin !== allowedOrigin) {
      sendJson(response, 403, { error: "This origin is not allowed to access the gallery." });
      return;
    }

    if (origin) {
      response.setHeader("Access-Control-Allow-Origin", allowedOrigin);
      response.setHeader("Vary", "Origin");
    }

    if (request.method === "OPTIONS") {
      response.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
      response.setHeader("Access-Control-Allow-Headers", "Content-Type");
      response.writeHead(204);
      response.end();
      return;
    }

    if (request.method !== "GET" || request.url !== "/api/videos") {
      sendJson(response, 404, { error: "Not found." });
      return;
    }

    const { CLOUDINARY_CLOUD_NAME: cloudName, CLOUDINARY_API_KEY: apiKey, CLOUDINARY_API_SECRET: apiSecret } = environment;
    if (!cloudName || !apiKey || !apiSecret) {
      sendJson(response, 503, { error: "Gallery API is missing its Cloudinary environment configuration." });
      return;
    }

    try {
      if (cachedVideos && Date.now() < cacheExpiresAt) {
        sendJson(response, 200, { videos: cachedVideos }, "public, max-age=15");
        return;
      }
      if (!pendingSearch) {
        pendingSearch = fetchVideos({ cloudName, apiKey, apiSecret, fetchImpl })
          .then((videos) => {
            cachedVideos = videos;
            cacheExpiresAt = Date.now() + CACHE_MS;
            return videos;
          })
          .finally(() => {
            pendingSearch = null;
          });
      }
      const videos = await pendingSearch;
      sendJson(response, 200, { videos }, "public, max-age=15");
    } catch (error) {
      console.error(`Cloudinary gallery request failed: ${error.message}`);
      sendJson(response, 502, { error: "Could not load the Cloudinary video gallery. Try refreshing in a moment." });
    }
  });
}

async function fetchVideos({ cloudName, apiKey, apiSecret, fetchImpl }) {
  const endpoint = `${SEARCH_URL}/${encodeURIComponent(cloudName)}/resources/search`;
  const credentials = Buffer.from(`${apiKey}:${apiSecret}`).toString("base64");
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      expression: SEARCH_EXPRESSION,
      sort_by: [{ created_at: "desc" }],
      max_results: 100,
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    throw new Error(`Cloudinary returned HTTP ${response.status}.`);
  }
  const result = await response.json();
  if (!result || !Array.isArray(result.resources)) {
    throw new Error("Cloudinary returned an invalid search response.");
  }

  return result.resources
    .filter((asset) => asset && typeof asset.secure_url === "string" && typeof asset.public_id === "string")
    .map((asset) => ({
      name: typeof asset.display_name === "string" && asset.display_name
        ? asset.display_name
        : asset.public_id,
      secureUrl: asset.secure_url,
      bytes: asset.bytes,
      width: asset.width,
      height: asset.height,
      createdAt: asset.created_at,
    }));
}

function sendJson(response, status, body, cacheControl = "no-store") {
  response.writeHead(status, {
    "Cache-Control": cacheControl,
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(body));
}

if (require.main === module) {
  const server = createServer();
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, "0.0.0.0", () => {
    console.log(`TropaDrop gallery API listening on port ${port}`);
  });
}

module.exports = { createServer };
