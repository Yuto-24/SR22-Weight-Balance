"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { build, verify } = require("../pages/build.cjs");

test("reject extra files, symlinks and changes to reviewed content", t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wb-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const dir = path.join(tmp, "dist");
  build(dir);
  assert.throws(() => build(dir), { code: "EEXIST" });
  for (const file of ["README.md", "wb/original.xlsx", "wb/charts/people.csv"]) {
    fs.writeFileSync(path.join(dir, file), "dummy");
    assert.throws(() => verify(dir));
    fs.unlinkSync(path.join(dir, file));
  }
  const file = path.join(dir, "wb/app.js");
  fs.appendFileSync(file, "// dummy");
  assert.throws(() => verify(dir));
  fs.unlinkSync(file);
  assert.throws(() => verify(dir));
  fs.symlinkSync(path.resolve(__dirname, "../web/app.js"), file);
  assert.throws(() => verify(dir));
});
