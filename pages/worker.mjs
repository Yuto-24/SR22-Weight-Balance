// Pages advanced mode. Keep routing independent of Pages' HTML redirects and SPA fallback.
const views = new Set(["input", "balance", "airport", "settings", "help", "takeoff", "landing"]);
const headers = {
  "Cache-Control": "no-store, no-transform",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "frame-ancestors 'none'",
};
const types = new Map([
  ["/wb/", "text/html; charset=utf-8"],
  ["/wb/style.css", "text/css; charset=utf-8"],
  ...["app", "aircraft", "balance", "handoff", "kyushu", "performance"]
    .map(name => ["/wb/" + name + ".js", "text/javascript; charset=utf-8"]),
  ..."RJFM RJFK RJFU RJFS RJFT RJFG RJFO RJFC RJFE RJOM RJOK RJOT RJOB RJOA".split(" ")
    .map(code => ["/wb/charts/" + code + ".png", "image/png"]),
]);

export default {
  async fetch(request, env) {
    const { method } = request;
    if (method !== "GET" && method !== "HEAD") {
      return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, HEAD" } });
    }
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/wb") {
      // Match server.cjs: stop at the second literal "?" before decoding the query.
      const [, search] = url.search.split("?", 2);
      const view = new URLSearchParams(search).get("view");
      const Location = "/wb/" + (views.has(view) ? "?view=" + view : "");
      return new Response(null, { status: 302, headers: { ...headers, Location } });
    }
    if (url.pathname === "/wb/index.html") url.pathname = "/wb/";
    const type = types.get(url.pathname);
    if (!type) return new Response(null, { status: 404, headers });

    url.search = "";
    const asset = await env.ASSETS.fetch(new Request(url, { method }));
    if (asset.status !== 200) return new Response(null, { status: 502, headers });
    return new Response(asset.body, { headers: { ...headers, "Content-Type": type } });
  },
};
