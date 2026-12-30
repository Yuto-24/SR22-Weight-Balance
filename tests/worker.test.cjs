"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { build, verify, names, moduleName } = require("../worker/build.cjs");
const { createServer } = require("../server.cjs");

const host = "sr22.yuto24.com";
const dispatch = "/wb/invalid-path";
const tag = "x-sr22-wb-uri";
const encode = raw => Buffer.from(raw).toString("base64");
const contract = ["allow","location","content-type","cache-control","content-security-policy",
  "referrer-policy","x-content-type-options","content-length"];
const common = {
  "cache-control":"no-store, no-transform", "content-security-policy":"frame-ancestors 'none'",
  "referrer-policy":"no-referrer", "x-content-type-options":"nosniff",
};
function tmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wb-worker-"));
  t.after(() => fs.rmSync(dir, { recursive:true, force:true }));
  return dir;
}
test("Worker output rejects extra, missing, changed and linked files", t => {
  const dir = path.join(tmp(t), "output");
  build(dir);
  verify(dir);
  assert.throws(() => build(dir), {code:"EEXIST"});
  const extra = path.join(dir, "bundle/assets/original.xlsx");
  fs.writeFileSync(extra, "synthetic");
  assert.throws(() => verify(dir));
  fs.unlinkSync(extra);
  const file = path.join(dir, "bundle", moduleName(0));
  const bytes = fs.readFileSync(file);
  fs.appendFileSync(file, "synthetic");
  assert.throws(() => verify(dir));
  fs.unlinkSync(file);
  assert.throws(() => verify(dir));
  fs.symlinkSync(path.join(__dirname, "../web", names[0]), file);
  assert.throws(() => verify(dir));
  fs.unlinkSync(file);
  fs.writeFileSync(file, bytes);
  verify(dir);
});
function request(port, raw, method, headers = {}) {
  return new Promise((resolve,reject) => {
    const req = http.request({host:"127.0.0.1",port,path:raw,method,headers}, res => {
      const chunks = [];
      res.on("data", b => chunks.push(b));
      res.on("end", () => resolve({status:res.statusCode, body:Buffer.concat(chunks),
        headers:Object.fromEntries(contract.filter(k=>res.headers[k]!==undefined).map(k=>[k,res.headers[k]]))}));
    });
    req.on("error", reject);
    req.end();
  });
}
test("Deployed Worker contract in isolated workerd: exact assets, invalid and forged paths", async t => {
  const dir = tmp(t);
  const output = path.join(dir, "output");
  build(output);
  const modules = names.map((_,i) => '(name = "' + moduleName(i) + '", data = embed "output/bundle/' + moduleName(i) + '")');
  // Workerd has no network service: any unexpected outbound fetch is blocked.
  const config = `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
 services = [(name="wb", worker=(modules=[(name="worker.mjs", esModule=embed "output/bundle/worker.mjs"),${modules.join(",")}], compatibilityDate="2026-01-01",globalOutbound="blocked")),
 (name="blocked",worker=(modules=[(name="blocked.mjs",esModule="export default {fetch(){return new Response(null,{status:599})}}")],compatibilityDate="2026-01-01"))],
 sockets=[(name="http",address="127.0.0.1:0",http=(forwardedProtoHeader="X-Forwarded-Proto"),service="wb")]);
`;
  fs.writeFileSync(path.join(dir,"local.capnp"),config);
  const executable = path.resolve(__dirname, "../node_modules/.bin/workerd");
  const worker = spawn(executable, ["serve",path.join(dir,"local.capnp"),"--control-fd=3"],
    {stdio:["ignore","ignore","pipe","pipe"]});
  t.after(() => { worker.kill(); });
  let errors = "";
  worker.stderr.on("data", b=>errors+=b);
  const port = await new Promise((resolve,reject) => {
    let buffer="";
    const timer=setTimeout(()=>reject(Error("Workerd startup timed out: "+errors)),10000);
    worker.on("error",e=>{clearTimeout(timer);reject(e)});
    worker.on("exit",code=>{clearTimeout(timer);reject(Error("Workerd exited "+code+": "+errors))});
    worker.stdio[3].on("data", b => {
      buffer+=b;
      for(const line of buffer.split("\n")) {
        try { const value=JSON.parse(line); if(value.port){clearTimeout(timer);resolve(value.port);} } catch {}
      }
    });
  });
  const legacy=createServer().listen(0,"127.0.0.1");
  t.after(()=>legacy.close());
  await once(legacy,"listening");
  const direct=(raw,method,original) => request(port,raw,method,{
    Host:host,"X-Forwarded-Proto":"https",...(original===null?{}:{[tag]:original})});
  const check=async(raw,method)=>{
    const [expected,actual]=await Promise.all([request(legacy.address().port,raw,method),direct(dispatch,method,encode(raw))]);
    assert.equal(actual.status,expected.status,raw+" "+method);
    // Transport-level Content-Length for an empty denial is not a security header.
    if(expected.status!==200){delete expected.headers["content-length"];delete actual.headers["content-length"];}
    assert.deepEqual(actual.headers,expected.headers,raw+" "+method);
    assert(actual.body.equals(expected.body),raw+" "+method);
  };
  for(const name of names) for(const method of ["GET","HEAD"]) await check("/wb/"+name,method);
  for(const raw of ["/wb","/wb/","/wb?view=airport?x","/wb?view=airport%3Fx",
    ...["input","balance","airport","settings","help","takeoff","landing","other"].map(x=>"/wb?view="+x),
    "/wb/charts/../aircraft.js","/wb/./app.js","/wb/charts/%2e%2e/aircraft.js","/wb/../",
    "/wb/.git/config","/wb/server.cjs","/wb/pages/assets.json","/wb/original.xlsx","/wb/README.md",
    "/wb/assets/00.bin","/wb/charts/RJZZ.png","/wb/invalid-path"]) {
    for(const method of ["GET","HEAD","OPTIONS"]) await check(raw,method);
  }
  for(const raw of ["/wb/../wb/invalid-path","/wb/%2e%2e/wb/invalid-path","/wb2/../wb/invalid-path"]) {
    for(const method of ["GET","HEAD","OPTIONS"]) {
      const actual=await direct(raw,method,encode("/wb/aircraft.js"));
      delete actual.headers["content-length"];
      const outside=raw.startsWith("/wb2/");
      assert.equal(actual.status,outside||method!=="OPTIONS"?404:405);
      assert.equal(actual.body.length,0);
      assert.deepEqual(actual.headers,outside?{}:{...common,...(method==="OPTIONS"?{allow:"GET, HEAD"}:{})});
    }
  }
  for(const original of [null,"invalid",encode("/wb2"),encode("/wb/")+" , "+encode("/wb/aircraft.js")]) {
    const actual=await direct(dispatch,"GET",original);
    assert.equal(actual.status,404);
    assert.equal(actual.body.length,0);
    delete actual.headers["content-length"];
    assert.deepEqual(actual.headers,{});
  }
});
