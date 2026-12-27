"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Handoff = require("../web/handoff");
const Balance = require("../web/balance");
const runways = require("../web/performance");
const sample = require("./fixtures/wb-handoff-v1.json");
const decode = p => Handoff.decode(Buffer.from(JSON.stringify(p)));
const missing = { value: null, source: "missing" };

test("NavMate v1 maps only supported first-leg inputs, using the NAV LOG display BOF", () => {
  const p = decode(sample);
  assert.deepEqual(Handoff.inputs(p, runways), {
    date: "2026-09-16", fuel: "90", taxi: "yes", burnMode: "nav", burn: "16", hours: "", minutes: "",
    dep: "RJFM", depRWY: "09", depQnh: "2978", depTemp: "26.58969316642026", depWind: "", depTime: "",
    dest: "RJFS", destRWY: "29", destQnh: "", destTemp: "27.507636540633143", destWind: "", destTime: "",
    intersection: "通常", oppIntersection: "通常", destTwy: "通常", destOppTwy: "通常",
  });
  p.departure.windFromDeg = missing;
  p.departure.windKt = { value: 5, source: "taf" };
  p.departure.oatC.value = -1.2e-7;
  p.departure.qnhInHg.value = 0.01;
  p.arrival.qnhInHg.source = "inapplicable";
  p.arrival.runway.value = "29R";
  p.arrival.oatC = missing;
  const patch = Handoff.inputs(decode(p), runways);
  assert.equal(patch.depQnh, "0001");
  assert.equal(patch.depTemp, "-0.00000012");
  for (const k of ["depWind", "destQnh", "destRWY", "destTemp"]) assert.equal(patch[k], "");
  p.arrival.icao = "ZZZZ";
  assert.throws(() => Handoff.inputs(decode(p), runways), /未対応/);
});

test("reject malformed bytes, extra or missing keys, ambiguous values, units and sources", () => {
  assert.throws(() => Handoff.decode(Buffer.from([0xff])));
  const json = JSON.stringify(sample);
  for (const raw of ["{", json.replace("{", '{"version":2,'), json.replace("26.58969316642026", "1e999")])
    assert.throws(() => Handoff.decode(Buffer.from(raw)));
  for (const change of [
    p => delete p.departure, p => delete p.arrival.windFromDeg.source, p => delete p.arrival.runway,
    p => p.people = [], p => p.arrival.id = 1, p => p.departure.oatC.unit = "F",
    p => p.format = "other", p => p.version = "1", p => p.version = 2,
    p => p.fobUsGal = "90", p => p.fobUsGal = 0, p => p.fobUsGal = 201, p => p.fobUsGal = 0.0000001,
    p => p.navBofUsGal = -1, p => p.navBofUsGal = 16.020205, p => p.taxiRunupUsGal = 9,
    p => p.departure.icao = "rjfm", p => p.arrival.runway.value = "37", p => p.arrival.runway.value = 29,
    p => p.departure.qnhInHg.value = 2978, p => p.departure.qnhInHg.value = 29.789,
    p => p.arrival.qnhInHg.source = "manual", p => p.departure.runway.source = "missing",
    p => p.departure.oatC.source = "taf", p => p.departure.windKt.value = -1,
    p => p.arrival.windKt.source = "inapplicable", p => p.departure.windFromDeg.value = 361,
    p => p.arrival.windFromDeg.value = 0, p => p.departure.windFromDeg.source = "navlog",
    p => p.flightDate = "2026-09-15", p => p.eteSeconds = 0, p => p.eteSeconds = "3079.30752590058",
    p => p.etdJst = "2026-09-16T03:00:00Z", p => p.etaUtc = "2026-09-16T03:51:19.308Z",
    p => {p.flightDate = "2026-09-31"; p.etdJst = p.flightDate+"T12:00:00+09:00"; p.etaUtc = "2026-10-01T03:51:19.307Z";},
  ]) {
    const bad = structuredClone(sample);
    change(bad);
    assert.throws(() => decode(bad), Error, String(change));
  }
});

test("fractional ETE crosses midnight in JST without becoming forecast time or flight burn", () => {
  const p = decode({...sample, etdJst:"2026-09-16T23:59:59+09:00", eteSeconds:1.001,
    etaUtc:"2026-09-16T15:00:00.001Z", navBofUsGal:0, fobUsGal:92.000001});
  const patch = Handoff.inputs(p, runways);
  assert.equal(patch.fuel, "92.000001");
  assert.equal(Balance.fuelUsed(patch), 0);
  assert.equal(patch.destTime, "");
});

test("synthetic Excel W&B rows 14–21 match before display rounding, with Run up deducted once", () => {
  for (const [taxi, used, remaining] of [[1.5,16,72.5],[0,16,74],[1.5,16.1,72.4]]) {
    const p = decode({...sample, navBofUsGal:used, taxiRunupUsGal:taxi});
    const input = Handoff.inputs(p, runways);
    assert.equal(input.burn, String(used));
    const result = Balance.calculate({...input, empty:2300, index:318, seat0:150, seat1:0, seat2:0, seat3:0, bagMode:"sheet"});
    assert.equal(result.burn, used);
    assert.equal(result.taxi, taxi ? 9 : 0);
    assert.equal(result.remaining, remaining);
    const zero = 2300 + 150 + 52;
    const moment = 318 + (150 * 143.5 + 52 * 208) / 1000;
    const ramp = moment + 540 * 154.9 / 1000;
    const takeoff = ramp - (taxi ? 1.3941 : 0);
    for (const [phase, weight, index] of [
      ["zero", zero, moment], ["ramp", zero + 540, ramp], ["takeoff", zero + (taxi ? 531 : 540), takeoff],
      ["landing", zero + 6 * remaining, takeoff - used * 6 * 154.9 / 1000],
    ]) {
      const row = result.rows.find(r => r.phase === phase);
      assert.equal(row.weight, weight);
      assert.ok(Math.abs(row.index - index) < 1e-8);
      assert.ok(Math.abs(row.cg - 1000 * index / weight) < 1e-8);
    }
  }
});
