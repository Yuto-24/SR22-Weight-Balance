"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { verifyAssets } = require("../pages/build.cjs");
const assets = require("../pages/assets.json");
const web = path.join(__dirname, "../web");
const output = path.join(__dirname, "../worker-dist");
const names = Object.keys(assets);
const moduleName = i => "assets/" + String(i).padStart(2, "0") + ".bin";
const config = fs.readFileSync(path.join(__dirname, "wrangler.toml"));
const handler = fs.readFileSync(path.join(__dirname, "handler.mjs"), "utf8");
function source() {
  return names.map((_, i) => 'import a' + i + ' from "./' + moduleName(i) + '";\n').join("") +
    "const assets=new Map([" + names.map((name, i) =>
      "[" + JSON.stringify("/wb/" + name) + ",a" + i + "]").join(",") + "]);\n" + handler;
}
function files(dir, expected) {
  assert(fs.lstatSync(dir).isDirectory(), "Expected real directory");
  assert.deepEqual(fs.readdirSync(dir).sort(), expected.sort(), "Unexpected file list");
}
function exact(file, expected) {
  assert(fs.lstatSync(file).isFile(), "Expected regular file");
  assert(fs.readFileSync(file).equals(expected), "Unexpected content: " + file);
}
function verify(dir) {
  verifyAssets(web);
  files(dir, ["wrangler.toml", "bundle"]);
  const bundle = path.join(dir, "bundle");
  files(bundle, ["worker.mjs", "assets"]);
  files(path.join(bundle, "assets"), names.map((_, i) => path.basename(moduleName(i))));
  exact(path.join(dir, "wrangler.toml"), config);
  exact(path.join(bundle, "worker.mjs"), Buffer.from(source()));
  for (const [i, name] of names.entries()) {
    exact(path.join(bundle, moduleName(i)), fs.readFileSync(path.join(web, name)));
  }
}
function build(dir) {
  verifyAssets(web);
  fs.mkdirSync(dir);
  const bundle = path.join(dir, "bundle");
  fs.mkdirSync(bundle);
  fs.mkdirSync(path.join(bundle, "assets"));
  for (const [i, name] of names.entries()) {
    fs.copyFileSync(path.join(web, name), path.join(bundle, moduleName(i)));
  }
  fs.writeFileSync(path.join(bundle, "worker.mjs"), source());
  fs.writeFileSync(path.join(dir, "wrangler.toml"), config);
  verify(dir);
}
if (require.main === module) {
  if (process.argv[2] === "--verify") verify(output);
  else if (process.argv.length === 2) build(output);
  else throw Error("Unexpected argument");
}
module.exports = { build, verify, names, moduleName };
