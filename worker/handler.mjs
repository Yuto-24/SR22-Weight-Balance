// Only for the exact HTTPS route, behind mandatory request-header replacement.
// No network, redirects to other origins, bindings, file system or asset fallback.
const origin = "https://sr22.yuto24.com";
const dispatchPath = "/wb/invalid-path";
const dispatch = origin + dispatchPath;
const common = {
  "Cache-Control": "no-store, no-transform",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "frame-ancestors 'none'",
};
const miss = () => new Response(null, {status:404});
function isWbPath(path) {
  const decoded = path.replace(/%([0-9a-f]{2})/gi, (_,hex) => String.fromCharCode(parseInt(hex,16)));
  return decoded === "/wb" || decoded.startsWith("/wb/");
}
function isRawWbDispatchCollision(url) {
  // Only classify the URL workerd actually received, not an untrusted header.
  // The strict dispatch match below remains the sole path that can serve bytes.
  if (!url.startsWith(origin + "/")) return false;
  const raw = url.slice(origin.length);
  if (/[\x00-\x20\x7f#]/.test(raw)) return false;
  const [path] = raw.split("?", 1);
  if (!isWbPath(path)) return false;
  const normalized = path
    .replace(/%([0-9a-f]{2})/gi, (encoded,hex) => {
      const c = String.fromCharCode(parseInt(hex,16));
      return /[a-z0-9._~-]/i.test(c) ? c : encoded.toUpperCase();
    })
    .replace(/\\/g, "/").replace(/\/{2,}/g, "/");
  try { return new URL(origin + normalized).pathname === dispatchPath; }
  catch { return false; }
}
function denyWb(method) {
  if (method !== "GET" && method !== "HEAD")
    return new Response(null,{status:405,headers:{...common,Allow:"GET, HEAD"}});
  return new Response(null,{status:404,headers:common});
}
function original(request) {
  const encoded = request.headers.get("x-sr22-wb-uri");
  if (!encoded || encoded.length > 24576 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return null;
  let uri;
  try { uri = atob(encoded); } catch { return null; }
  if (btoa(uri) !== encoded || !uri.startsWith("/") || /[\x00-\x20\x7f#]/.test(uri)) return null;
  // Mirror the old Node server, including truncation at a second literal '?'.
  const [path, query] = uri.split("?", 2);
  // The Tunnel classifies decoded paths. Only literal names may serve a file.
  if (!isWbPath(path)) return null;
  return { path, query };
}
export default {
  fetch(request) {
    if (request.url !== dispatch) {
      // An ungated, malformed W&B URL may reach this route after edge matching.
      // Preserve its original denial headers, without accepting its URL or URI tag.
      return isRawWbDispatchCollision(request.url) ? denyWb(request.method) : miss();
    }
    const fields = original(request);
    if (!fields) return miss();
    if (request.method !== "GET" && request.method !== "HEAD")
      return new Response(null,{status:405,headers:{...common,Allow:"GET, HEAD"}});
    const {path,query} = fields;
    if (path === "/wb") {
      const view = new URLSearchParams(query).get("view");
      const suffix = ["input","balance","airport","settings","help","takeoff","landing"].includes(view) ? "?view="+view : "";
      return new Response(null,{status:302,headers:{...common,Location:"/wb/"+suffix}});
    }
    const name = path === "/wb/" ? "/wb/index.html" : path;
    if (!assets.has(name)) return new Response(null,{status:404,headers:common});
    const mime = name.endsWith(".png") ? "image/png" : name.endsWith(".css") ? "text/css; charset=utf-8" : name.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/html; charset=utf-8";
    const body = assets.get(name);
    return new Response(request.method === "HEAD" ? null : body,{
      headers:{...common,"Content-Type":mime,"Content-Length":String(body.byteLength)}
    });
  }
};
