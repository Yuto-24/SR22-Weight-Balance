"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  airports, directions, intersections, pressureAltitude, slopes, strips,
  taxiways, twyStart, performanceDistances,
} = require("../web/performance.js");

test("every chart has a reciprocal pair and all offered starts have at least 1,200 m", () => {
  assert.equal(airports.length, 14);
  for (const code of airports) {
    const [left, right, length] = strips[code];
    assert.deepEqual([left, right].sort(), directions(code));
    assert.equal(Math.abs(Number(left) - Number(right)), 18);
    for (const rwy of [left, right]) {
      for (const reverse of [false, true]) {
        for (const twy of intersections[code]) {
          const start = twyStart(rwy, twy, reverse, code);
          if (!start) continue;
          assert.ok(start.remainingM >= 1200, [code, rwy, twy].join(" "));
          assert.equal(start.remainingM, (length - start.start) / 3.3);
        }
      }
    }
  }
  assert.equal(twyStart("27", "通常", false, "RJFM").start, 3500);
  assert.equal(twyStart("09", "通常", true, "RJFM").start, 450);
  assert.equal(twyStart("09", "N4", true, "RJFM"), null);
  assert.equal(twyStart("14", "03End", false, "RJFC"), null);
});

test("check remaining distance before rounding at 1,200 m", (t) => {
  const points = taxiways.RJFM.points;
  const saved = points.S6;
  t.after(() => { points.S6 = saved; });
  for (const remaining of [3959, 3960, 3961]) {
    points.S6 = strips.RJFM[2] - remaining;
    assert.equal(!!twyStart("27", "S6", false, "RJFM"), remaining >= 3960);
  }
});

const conditions = {
  code: "RJFM", rwy: "27", wind: "29017", weight: 3319, temp: "17",
  pa: pressureAltitude("RJFM", "3010"), ac: "ON", arrival: false, flaps: "100%",
};

test("both directions have distinct ground and air distances, rounded up in feet", () => {
  assert.equal(conditions.pa, -161);
  for (const [reverse, landing, ground, total] of [
    [false, false, 1101, 1860], [false, true, 1085, 2295],
    [true, false, 1826, 3091], [true, true, 2136, 4596],
  ]) {
    const grade = slopes.RJFM[reverse ? "09" : "27"][Number(landing)];
    assert.deepEqual(performanceDistances(conditions, landing, reverse, grade),
      { ground, air: total - ground, total });
  }
  // An exact integer with no corrections must not gain a foot.
  const calm = { ...conditions, wind: "00000", ac: "OFF" };
  assert.equal(performanceDistances(calm, false, false, 0).total, 1933);
});

test("RJFK runway 16 landing at the reciprocal gradient for all flap settings", () => {
  const arrival = {
    ...conditions, code: "RJFK", rwy: "34", wind: "34006", temp: "21",
    pa: pressureAltitude("RJFK", "2994"), arrival: true,
  };
  for (const [flaps, ground, air, total] of [
    ["100%", 1738, 1817, 3555], ["50%", 1814, 2075, 3889], ["0%", 2123, 2471, 4594],
  ]) {
    const row = performanceDistances({ ...arrival, flaps }, true, true, slopes.RJFK["16"][1]);
    assert.deepEqual(row, { ground, air, total });
  }
});

test("missing inputs or unsupported performance rows leave no distance", () => {
  for (const invalid of [{ wind: "" }, { temp: "" }, { pa: null }, { pa: 2001 },
    { temp: 41 }, { rwy: "" }, { weight: undefined }]) {
    const row = performanceDistances({ ...conditions, ...invalid }, false, false, 0);
    assert.equal(row.total, null);
    assert.ok(row.reason);
  }
});

// Characterize the current table selection, not approved operating limits.
test("takeoff uses the next altitude and temperature cells and switches above 2,900 lb", () => {
  const calm = { ...conditions, pa: 0, temp: "0", wind: "00000", ac: "OFF", weight: 2900 };
  for (const [change, total] of [
    [{ pa: -500 }, null], [{ pa: -499 }, 971], [{ temp: "-1" }, 971],
    [{}, 971], [{ pa: 1 }, 1019], [{ temp: "0.1" }, 1007],
    [{ pa: 2000, temp: "40" }, 1541], [{ temp: "40.1" }, null],
    [{ weight: 2900.1 }, 1680],
  ]) {
    assert.equal(performanceDistances({ ...calm, ...change }, false, false, 0).total,
      total, JSON.stringify(change));
  }
});

test("wind limits depend on phase, endpoint and runway direction", () => {
  const distance = (wind, landing, reverse, arrival = true) =>
    performanceDistances({ ...conditions, wind, arrival }, landing, reverse, 0).total;
  assert.ok(distance("27035", true, false) > 0);
  assert.equal(distance("27036", true, false), null);
  assert.ok(distance("27036", false, false) > 0);
  assert.ok(distance("27036", true, true) > 0);
  assert.ok(distance("27036", true, false, false) > 0);
  // TTL at 20°C and 0 ft is 1,933 ft before wind and air conditioning.
  const capped = Math.ceil(1933 * 1.5) + 150;
  for (const wind of ["27010", "27011"]) assert.equal(distance(wind, false, true), capped);
  assert.ok(distance("27010", true, true) < distance("27011", true, true));
});
