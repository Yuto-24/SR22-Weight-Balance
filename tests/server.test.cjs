const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const { createServer } = require("../server.cjs");

const dev = "wsl-sr22.yuto24.com";
const prod = "sr22.yuto24.com";
for (const [environment, allowed, blocked] of [
  ["local", "localhost", dev],
  ["development", dev, prod],
  ["production", prod, dev],
]) {
  test(
    environment + " serves the W&B bundle only on the intended host",
    async (t) => {
      const server = createServer(environment).listen(0, "127.0.0.1");
      t.after(() => server.close());
      await once(server, "listening");
      function request(path, host = allowed, method = "GET", extra = {}) {
        return new Promise((resolve, reject) => {
          const req = http.request(
            {
              hostname: "127.0.0.1",
              port: server.address().port,
              path,
              method,
              headers: { host, ...extra },
            },
            (res) => {
              res.resume();
              resolve(res);
            },
          );
          req.on("error", reject);
          req.end();
        });
      }
      assert.equal(
        (await request("/wb?view=landing&weight=1")).headers.location,
        "/wb/?view=landing",
      );
      assert.equal((await request("/wb?view=other")).headers.location, "/wb/");
      for (const view of ["input", "airport", "balance", "settings", "help"]) {
        assert.equal(
          (await request("/wb?view=" + view + "&name=redacted")).headers.location,
          "/wb/?view=" + view,
        );
      }
      const chart = await request("/wb/charts/RJFM.png");
      assert.equal(chart.statusCode, 200);
      assert.equal(chart.headers["content-type"], "image/png");
      for (const file of [
        "",
        "?view=takeoff",
        "style.css",
        "app.js",
        "balance.js",
        "aircraft.js",
        "kyushu.js",
        "performance.js",
      ]) {
        assert.equal((await request("/wb/" + file)).statusCode, 200);
      }
      for (const path of [
        "/wb/../README.md",
        "/wb/server.cjs",
        "/wb/unknown",
        "/wb/charts/RJZZ.png",
        "/wb/charts/../aircraft.js",
        "/wb/charts/index.html",
        "/aircraft.js",
        "/.git/config",
      ]) {
        assert.equal((await request(path)).statusCode, 404);
      }
      assert.equal((await request("/wb/", blocked)).statusCode, 404);
      assert.equal(
        (await request("/wb/", "localhost", "GET", { "cf-ray": "test" }))
          .statusCode,
        404,
      );
      assert.equal((await request("/wb/", allowed, "POST")).statusCode, 405);
      assert.equal((await request("/wb/", allowed, "HEAD")).statusCode, 200);
    },
  );
}
