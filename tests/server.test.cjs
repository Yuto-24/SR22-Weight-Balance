const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const { createServer } = require("../server.cjs");

async function startServer(t) {
  const server = createServer().listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  return (path, headers = {}, method = "GET") =>
    new Promise((resolve, reject) => {
      const req = http.request(
        { hostname: "127.0.0.1", port: server.address().port, path, method, headers },
        (res) => {
          res.resume();
          resolve(res);
        },
      );
      req.on("error", reject);
      req.end();
    });
}

test("serves the same bundle for direct and forwarded requests on any host", async (t) => {
  const request = await startServer(t);
  const forwarded = { "cf-ray": "test", "x-forwarded-for": "192.0.2.1" };
  for (const headers of [
    { host: "127.0.0.1:13222" },
    { host: "localhost", ...forwarded },
    { host: "wsl-sr22.yuto24.com", ...forwarded },
    { host: "sr22.yuto24.com", ...forwarded },
    { host: "another.example:8080" },
  ]) {
    for (const file of [
      "",
      "?view=takeoff",
      "index.html",
      "style.css",
      "app.js",
      "balance.js",
      "aircraft.js",
      "kyushu.js",
      "handoff.js",
      "performance.js",
      "charts/RJFM.png",
    ]) {
      const res = await request("/wb/" + file, headers);
      assert.equal(res.statusCode, 200, headers.host + "/wb/" + file);
      if (file.endsWith(".png")) assert.equal(res.headers["content-type"], "image/png");
    }
  }
});

test("redirects to a relative W&B URL and keeps only supported views", async (t) => {
  const request = await startServer(t);
  for (const path of ["/", "/wb"]) {
    for (const view of ["input", "airport", "balance", "settings", "help", "takeoff", "landing"]) {
      const res = await request(path + "?view=" + view + "&weight=1", {
        host: "sr22.yuto24.com",
      });
      assert.equal(res.statusCode, 302);
      assert.equal(res.headers.location, "/wb/?view=" + view);
    }
  }
  assert.equal((await request("/wb?view=other")).headers.location, "/wb/");
});

test("limits files and methods even for forwarded requests", async (t) => {
  const request = await startServer(t);
  const headers = { host: "another.example", "cf-ray": "test" };
  for (const path of [
    "/wb/../README.md",
    "/wb/server.cjs",
    "/wb/tests/fixtures/wb-handoff-v1.json",
    "/wb/unknown",
    "/wb/charts/RJZZ.png",
    "/wb/charts/../aircraft.js",
    "/wb/charts/index.html",
    "/aircraft.js",
    "/.git/config",
  ]) {
    assert.equal((await request(path, headers)).statusCode, 404);
  }
  const post = await request("/wb/", headers, "POST");
  assert.equal(post.statusCode, 405);
  assert.equal(post.headers.allow, "GET, HEAD");
  assert.equal((await request("/wb/", headers, "HEAD")).statusCode, 200);
});
