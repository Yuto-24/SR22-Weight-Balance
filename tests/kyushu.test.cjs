"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { day, parse } = require("../web/kyushu.js");

test("forecast day changes at 15:00 JST", () => {
  assert.equal(day(Date.parse("2026-12-31T14:59:59+09:00")), "2026-12-31");
  assert.equal(day(Date.parse("2026-12-31T15:00:00+09:00")), "2027-01-01");
});

test("accept only the selected forecast day and one record per airport and time", () => {
  const date = "2026-12-20";
  const row = { airport: "RJFM", time: "0900", wind: "09004", temp: 10, rwy: "09",
    qnh: "2992", model_run_utc: "2026-12-19T18:00:00Z" };
  const run = (forecasts) => parse({ date_jst: date, forecasts }, date);
  assert.equal(run([row]).get("RJFM:0900").wind, "09004");
  assert.throws(() => parse({ date_jst: date, forecasts: [row] }, "2026-12-21"));
  assert.throws(() => run([row, row]));
  for (const bad of [{ wind: "36101" }, { rwy: "39" }, { qnh: "" }, { time: "0901" }]) {
    assert.throws(() => run([{ ...row, ...bad }]));
  }
});
