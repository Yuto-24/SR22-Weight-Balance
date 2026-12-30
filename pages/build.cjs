"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const assets = require("./assets.json");

const web = path.join(__dirname, "../web");
const dist = path.join(__dirname, "../dist");
const worker = path.join(__dirname, "worker.mjs");

function checkDirectory(dir, names) {
  assert(fs.lstatSync(dir).isDirectory(), "Expected real directory");
  assert.deepEqual(fs.readdirSync(dir).sort(), names.sort(), "Unexpected file list");
}

function readFile(file) {
  assert(fs.lstatSync(file).isFile(), "Expected regular file");
  return fs.readFileSync(file);
}

function verifyAssets(dir) {
  const names = Object.keys(assets);
  checkDirectory(dir, ["charts", ...names.filter(name => !name.includes("/"))]);
  checkDirectory(path.join(dir, "charts"), names.filter(name => name.startsWith("charts/"))
    .map(name => path.basename(name)));
  for (const name of names) {
    const bytes = readFile(path.join(dir, name));
    const digest = createHash("sha256").update(bytes).digest("hex");
    assert.equal(digest, assets[name], "Unreviewed asset: " + name);
  }
}

function verify(output) {
  checkDirectory(output, ["_worker.js", "wb"]);
  assert(readFile(path.join(output, "_worker.js")).equals(readFile(worker)), "Unexpected worker");
  verifyAssets(path.join(output, "wb"));
}

function build(output) {
  verifyAssets(web);
  // Never merge into, follow a link to, or recursively delete a previous build.
  fs.mkdirSync(output);
  const wb = path.join(output, "wb");
  fs.mkdirSync(wb);
  fs.mkdirSync(path.join(wb, "charts"));
  for (const name of Object.keys(assets)) {
    fs.copyFileSync(path.join(web, name), path.join(wb, name));
  }
  fs.copyFileSync(worker, path.join(output, "_worker.js"));
  verify(output);
}

if (require.main === module) build(dist);
module.exports = { build, verify, verifyAssets };
