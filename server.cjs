"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { airports } = require("./web/performance.js");
const views = new Set(["input", "balance", "airport", "settings", "help", "takeoff", "landing"]);
const mime = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".png": "image/png",
};

// Read only this snapshot at startup. Never serve the repository root.
const files = new Map(
  [
    "index.html", "style.css", "app.js", "balance.js", "aircraft.js",
    "kyushu.js", "performance.js",
    ...airports.map((code) => `charts/${code}.png`),
  ].map(
    (name) => [
      "/wb/" + name,
      {
        type: mime[path.extname(name)],
        body: fs.readFileSync(path.join(__dirname, "web", name)),
      },
    ],
  ),
);
const environments = {
  local: null,
  development: "wsl-sr22.yuto24.com",
  production: "sr22.yuto24.com",
};

function createServer(environment = "local") {
  if (!Object.hasOwn(environments, environment))
    throw Error("Unknown SR22 environment");
  const hostname = environments[environment];
  return http.createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store, no-transform");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
    const host = (req.headers.host || "").toLowerCase().replace(/:\d+$/, "");
    const local = host === "localhost" || host === "127.0.0.1";
    if (
      (!local || req.headers["cf-ray"] || req.headers["x-forwarded-for"]) &&
      host !== hostname
    ) {
      return res.writeHead(404).end();
    }
    if (!["GET", "HEAD"].includes(req.method))
      return res.writeHead(405, { Allow: "GET, HEAD" }).end();
    const [pathname, search] = req.url.split("?");
    if (pathname === "/wb" || (local && pathname === "/")) {
      const view = new URLSearchParams(search).get("view");
      const suffix = views.has(view)
        ? "?view=" + view
        : "";
      return res.writeHead(302, { Location: "/wb/" + suffix }).end();
    }
    const file = files.get(pathname === "/wb/" ? "/wb/index.html" : pathname);
    if (!file) return res.writeHead(404).end();
    res.writeHead(200, {
      "Content-Type": file.type === "image/png" ? file.type : file.type + "; charset=utf-8",
      "Content-Length": file.body.length,
    });
    res.end(file.body);
  });
}

if (require.main === module) {
  createServer(process.argv[2]).listen(
    Number(process.env.PORT || 13222),
    process.argv[3] === "--container" ? "0.0.0.0" : "127.0.0.1",
  );
}
module.exports = { createServer };
