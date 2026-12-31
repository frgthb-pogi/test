const assert = require("node:assert/strict");
const { after, test } = require("node:test");
const { createServer } = require("../server");

const servers = [];

after(async () => {
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
});

async function startServer(options) {
  const server = createServer(options);
  servers.push(server);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

const validEnvironment = {
  ALLOWED_ORIGIN: "https://upload-irqv.onrender.com",
  CLOUDINARY_CLOUD_NAME: "sample-cloud",
  CLOUDINARY_API_KEY: "sample-key",
  CLOUDINARY_API_SECRET: "sample-secret",
};

test("returns tagged Cloudinary videos and caches the search", async () => {
  let requestCount = 0;
  const baseUrl = await startServer({
    environment: validEnvironment,
    fetchImpl: async (url, options) => {
      requestCount += 1;
      assert.equal(url, "https://api.cloudinary.com/v1_1/sample-cloud/resources/search");
      assert.equal(options.method, "POST");
      assert.match(options.headers.Authorization, /^Basic /);
      assert.equal(JSON.parse(options.body).expression, "resource_type:video AND tags=tropadrop");
      return {
        ok: true,
        json: async () => ({
          resources: [{
            display_name: "clip.mp4",
            public_id: "tropa/clip",
            secure_url: "https://res.cloudinary.com/sample-cloud/video/upload/v1/tropa/clip.mp4",
            bytes: 4096,
            width: 1920,
            height: 1080,
            created_at: "2026-12-31T00:00:00Z",
          }],
        }),
      };
    },
  });

  const first = await fetch(`${baseUrl}/api/videos`, {
    headers: { Origin: validEnvironment.ALLOWED_ORIGIN },
  });
  const body = await first.json();
  const second = await fetch(`${baseUrl}/api/videos`, {
    headers: { Origin: validEnvironment.ALLOWED_ORIGIN },
  });

  assert.equal(first.status, 200);
  assert.equal(first.headers.get("access-control-allow-origin"), validEnvironment.ALLOWED_ORIGIN);
  assert.equal(body.videos[0].name, "clip.mp4");
  assert.equal(body.videos[0].secureUrl, "https://res.cloudinary.com/sample-cloud/video/upload/v1/tropa/clip.mp4");
  assert.equal(second.status, 200);
  assert.equal(requestCount, 1);
});

test("rejects a different browser origin", async () => {
  let requestCount = 0;
  const baseUrl = await startServer({
    environment: validEnvironment,
    fetchImpl: async () => {
      requestCount += 1;
      throw new Error("Should not call Cloudinary");
    },
  });

  const response = await fetch(`${baseUrl}/api/videos`, {
    headers: { Origin: "https://unrelated.example" },
  });

  assert.equal(response.status, 403);
  assert.equal(requestCount, 0);
});

test("reports missing Render credentials instead of returning an empty gallery", async () => {
  const baseUrl = await startServer({
    environment: { ALLOWED_ORIGIN: validEnvironment.ALLOWED_ORIGIN },
    fetchImpl: async () => {
      throw new Error("Should not call Cloudinary");
    },
  });

  const response = await fetch(`${baseUrl}/api/videos`);
  const body = await response.json();

  assert.equal(response.status, 503);
  assert.match(body.error, /missing its Cloudinary environment configuration/);
});
