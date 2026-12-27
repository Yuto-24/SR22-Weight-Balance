"use strict";

const { test, before, after } = require("node:test");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { createServer } = require("../server.cjs");

const flight = "sr22.review.flight.v1";
const preferences = "sr22.review.preferences.v2";
const settings = {
  people: [{ id: "test", name: "架空教官", weight: "160", role: "instructor" }],
  fixed: "42", per: "3", fuel: "65", taxi: "yes",
  fleet: { "71MA": { empty: "2300", index: "320" } },
};
let browser, server, url;

before(async () => {
  server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  url = "http://127.0.0.1:" + server.address().port + "/wb/";
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  server.close();
});

async function setup(t) {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [{
    origin: new URL(url).origin,
    localStorage: [{ name: preferences, value: JSON.stringify(settings) }],
  }] } });
  const errors = [];
  context.on("weberror", (e) => errors.push(e.error().message));
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, []);
  });
  await context.route("https://kyushu-wx.yuto24.com/**", (r) => r.fulfill({ status: 503 }));
  context.setDefaultTimeout(4000);
  const page = await context.newPage();
  await page.goto(url);
  return page;
}
const field = (p, key) => p.locator('[data-k="' + key + '"]');
const tab = (p, view) => p.click('nav [data-go="' + view + '"]');
const output = (p, key) => p.locator('[data-out="' + key + '"]').first().textContent();
const stored = (p, key = flight) => p.evaluate((k) => localStorage.getItem(k), key);
async function reset(p) {
  p.once("dialog", (dialog) => dialog.accept());
  await p.click("#clear");
}

test("three legs restore inputs, seat changes, fuel carry and distances until a new flight", async (t) => {
  let p = await setup(t);
  const context = p.context();
  await field(p, "date").fill("2030-05-20");
  for (const [key, value] of Object.entries({
    dep: "RJFM", dest: "RJFK", to2: "RJFT", to3: "RJFM",
    run2: "no", run3: "yes", ac2: "OFF", flaps3: "50%",
  })) await field(p, key).selectOption(value);
  await p.click("#conditions summary");
  await field(p, "depRWY").selectOption("27");
  await p.click('[data-method="3"][value="nav"]');
  for (const [key, value] of Object.entries({
    depWind: "26008", depTemp: "23", depQnh: "2991",
    burn: "10", hours2: "1", minutes2: "00", burn3: "5",
  })) await field(p, key).fill(value);
  await tab(p, "balance");
  await field(p, "code").selectOption("71MA");
  await field(p, "fuel").fill("70");
  await field(p, "pick0").selectOption("once");
  await field(p, "name0").fill("架空学生");
  await field(p, "seat0").fill("150");
  await field(p, "pick1").selectOption("test");
  await p.selectOption("#flightLeg", "2");
  await field(p, "pick1").selectOption("");
  await p.selectOption("#flightLeg", "3");
  await field(p, "pick2").selectOption("unknown");
  const landing = await output(p, "landingWt");
  assert.equal(landing, "2,881.0"); // 2300 + 150 + 170 + 48 + 35.5 * 6
  await p.selectOption("#flightLeg", "1");
  await tab(p, "airport");
  await p.click("#toggleReverse");
  await field(p, "oppIntersection").selectOption("N2");
  const distances = () => p.locator("#distanceRows strong").allTextContents();
  const expected = await distances();
  assert.equal(expected.length, 4);
  assert.ok(expected.every((v) => /\d/.test(v)));
  await p.reload();
  await p.click("#toggleReverse");
  assert.equal(await field(p, "oppIntersection").inputValue(), "N2");
  assert.deepEqual(await distances(), expected);
  await p.close();
  p = await context.newPage();
  await p.goto(url);
  for (const [key, value] of Object.entries({
    date: "2030-05-20", dep: "RJFM", dest: "RJFK", to2: "RJFT", to3: "RJFM",
    run2: "no", ac2: "OFF", flaps3: "50%", depWind: "26008", minutes2: "00", burn3: "5",
  })) assert.equal(await field(p, key).inputValue(), value, key);
  assert.equal(await output(p, "remaining3"), "35.5");
  await tab(p, "balance");
  assert.equal(await field(p, "pick1").inputValue(), "test");
  await p.selectOption("#flightLeg", "3");
  assert.equal(await field(p, "name0").inputValue(), "架空学生");
  assert.equal(await field(p, "pick1").inputValue(), "");
  assert.equal(await output(p, "landingWt"), landing);
  await p.click("#inheritSeats");
  await p.reload();
  await p.selectOption("#flightLeg", "3");
  assert.equal(await field(p, "pick2").inputValue(), "");
  await reset(p);
  assert.equal(await stored(p), null);
  assert.deepEqual(JSON.parse(await stored(p, preferences)), settings);
  await p.reload();
  assert.equal(await field(p, "dep").inputValue(), "");
  assert.equal(await field(p, "taxi").inputValue(), "yes");
  await tab(p, "balance");
  assert.equal(await field(p, "code").inputValue(), "");
  assert.equal(await field(p, "pick0").inputValue(), "");
  assert.equal(await field(p, "fuel").inputValue(), "65.0");
  assert.equal(await output(p, "landingWt"), "—");
});

test("invalid records and failed saves cannot revive the last computed flight", async (t) => {
  const p = await setup(t);
  await tab(p, "balance");
  await field(p, "code").selectOption("71MA");
  await field(p, "pick0").selectOption("test");
  assert.notEqual(await output(p, "takeoffWt"), "—");
  const snapshot = JSON.parse(await stored(p));
  await p.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException("quota", "QuotaExceededError"); };
  });
  await field(p, "fuel").fill("");
  assert.equal(await output(p, "takeoffWt"), "—");
  assert.match(await p.innerText("#notice"), /保存できません/);
  assert.equal(await stored(p), null);
  await p.reload();
  assert.equal(await field(p, "code").inputValue(), "");
  for (const bad of ["{", JSON.stringify({ ...snapshot, fields: { ...snapshot.fields, dest: "<bad>" } }),
    JSON.stringify({ ...snapshot, seats: [["missing", "", "", ""], [], []] })]) {
    await p.evaluate(([key, raw]) => localStorage.setItem(key, raw), [flight, bad]);
    await p.reload();
    assert.match(await p.innerText("#notice"), /復元できません/);
    assert.equal(await output(p, "takeoffWt"), "—");
    assert.equal(await field(p, "code").inputValue(), "");
  }
  await field(p, "code").selectOption("71MA");
  await p.evaluate(() => { Storage.prototype.removeItem = () => { throw Error(); }; });
  await reset(p);
  assert.match(await p.innerText("#notice"), /初期化できません/);
  assert.equal(await field(p, "code").inputValue(), "71MA");
  assert.deepEqual(JSON.parse(await stored(p, preferences)), settings);
});

test("forecast time and hand-edited fields survive reload, date changes clear only forecast values", async (t) => {
  const p = await setup(t);
  const date = await p.evaluate(() => Kyushu.day());
  await p.route("https://kyushu-wx.yuto24.com/**", (r) => r.fulfill({ json: {
    date_jst: date, forecasts: [{ airport: "RJFM", time: "0900", wind: "09004",
      temp: 10, rwy: "09", qnh: "2992", model_run_utc: date + "T00:00:00Z" }],
  } }));
  await field(p, "date").fill(date);
  await field(p, "dep").selectOption("RJFM");
  await p.click("[data-refresh-wx]");
  const time = p.locator('[data-wx-time="dep"]');
  await time.selectOption("0900");
  await p.reload();
  assert.equal(await time.inputValue(), "0900");
  assert.equal(await field(p, "depWind").inputValue(), "09004");
  await p.click("#conditions summary");
  await field(p, "depTemp").fill("18");
  await p.reload();
  await field(p, "date").fill("2035-06-01");
  await p.reload();
  assert.equal(await time.inputValue(), "");
  assert.equal(await field(p, "depWind").inputValue(), "");
  assert.equal(await field(p, "depTemp").inputValue(), "18");
});

test("use current master values, preserve deleted occupants, and respect reset in another tab", async (t) => {
  const p = await setup(t);
  await tab(p, "balance");
  await field(p, "code").selectOption("71MA");
  await field(p, "pick0").selectOption("test");
  assert.equal(await output(p, "zeroWt"), "2,505.0");
  await p.evaluate((key) => {
    const prefs = JSON.parse(localStorage.getItem(key));
    prefs.fleet["71MA"].empty = "2290";
    prefs.people[0].weight = "145";
    localStorage.setItem(key, JSON.stringify(prefs));
  }, preferences);
  await p.reload();
  assert.equal(await output(p, "zeroWt"), "2,480.0");
  await tab(p, "settings");
  p.once("dialog", (dialog) => dialog.accept());
  await p.click('[data-delete="test"]');
  await p.reload();
  await tab(p, "balance");
  assert.equal(await field(p, "name0").inputValue(), "架空教官");
  assert.equal(await output(p, "zeroWt"), "2,480.0");
  const other = await p.context().newPage();
  await other.goto(url);
  await reset(other);
  await p.waitForFunction(() => document.querySelector('[data-k="code"]').value === "");
  assert.equal(await output(p, "zeroWt"), "—");
  await field(p, "fuel").fill("45");
  await other.reload();
  await tab(other, "balance");
  assert.equal(await field(other, "pick0").inputValue(), "");
  assert.equal(await field(other, "fuel").inputValue(), "45.0");
});

test("a stale settings tab cannot delete or reclassify a newly assigned instructor", async (t) => {
  const p = await setup(t);
  await tab(p, "settings");
  const other = await p.context().newPage();
  await other.goto(url + "?view=balance");
  await field(other, "pick1").selectOption("test");
  await p.waitForSelector("#notice");
  p.on("dialog", (dialog) => dialog.accept());
  await p.click('[data-person="test"]');
  await p.selectOption("#personRole", "student");
  await p.click("#personForm [type=submit]");
  assert.deepEqual(JSON.parse(await stored(p, preferences)), settings);
  await p.click('[data-delete="test"]');
  assert.deepEqual(JSON.parse(await stored(p, preferences)), settings);
  await other.reload();
  assert.equal(await field(other, "pick1").inputValue(), "test");
});

test("failed seat conversion or roster write leaves both the roster and saved flight intact", async (t) => {
  const p = await setup(t);
  await tab(p, "balance");
  await field(p, "pick0").selectOption("test");
  const before = await stored(p);
  await tab(p, "settings");
  p.on("dialog", (dialog) => dialog.accept());
  for (const failedKey of [flight, preferences]) {
    await p.evaluate((key) => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, value) {
        if (k === key) {
          Storage.prototype.setItem = write;
          throw Error("quota");
        }
        write.call(this, k, value);
      };
    }, failedKey);
    await p.click('[data-delete="test"]');
    assert.deepEqual(JSON.parse(await stored(p, preferences)), settings);
    assert.equal(await stored(p), before);
  }
});

async function failWrite(p) {
  await p.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function () {
      Storage.prototype.setItem = write;
      throw Error("quota");
    };
  });
  await field(p, "fuel").fill("54");
  assert.match(await p.innerText("#notice"), /保存できません/);
}

test("unsaved inputs survive a master update and use current weights on recovery", async (t) => {
  const p = await setup(t);
  await tab(p, "balance");
  await field(p, "code").selectOption("71MA");
  await field(p, "pick0").selectOption("test");
  await failWrite(p);
  const other = await p.context().newPage();
  await other.goto(url);
  await other.evaluate((key) => {
    const prefs = JSON.parse(localStorage.getItem(key));
    prefs.fleet["71MA"].empty = "2290";
    prefs.people[0].weight = "145";
    prefs.fixed = "52";
    localStorage.setItem(key, JSON.stringify(prefs));
  }, preferences);
  await field(p, "date").fill("2030-02-01");
  assert.equal(await output(p, "zeroWt"), "2,490.0");
  assert.equal(await field(p, "fuel").inputValue(), "54.0");
  await p.reload();
  assert.equal(await output(p, "zeroWt"), "2,490.0");
  assert.equal(await field(p, "fuel").inputValue(), "54.0");
});

test("leaving settings refreshes weights without discarding or saving a failed draft", async (t) => {
  const p = await setup(t);
  await tab(p, "balance");
  await field(p, "code").selectOption("71MA");
  await field(p, "pick0").selectOption("test");
  await failWrite(p);
  await tab(p, "settings");
  const other = await p.context().newPage();
  await other.goto(url + "?view=settings");
  await other.click('[data-person="test"]');
  await other.fill("#personWeight", "145");
  await other.click("#personForm [type=submit]");
  await tab(p, "balance");
  assert.equal(await output(p, "zeroWt"), "2,490.0");
  assert.equal(await field(p, "fuel").inputValue(), "54.0");
  assert.match(await p.innerText("#notice"), /保存できません/);
  assert.equal(await stored(p), null);
});

test("a removed instructor blocks stale calculations until the unsaved seat is replaced", async (t) => {
  const p = await setup(t);
  await tab(p, "balance");
  await field(p, "code").selectOption("71MA");
  await field(p, "pick0").selectOption("unknown");
  await field(p, "pick1").selectOption("test");
  await failWrite(p);
  const other = await p.context().newPage();
  await other.goto(url + "?view=settings");
  other.once("dialog", (dialog) => dialog.accept());
  await other.click('[data-delete="test"]');
  await field(p, "date").fill("2030-02-01");
  assert.equal(await output(p, "zeroWt"), "—");
  assert.equal(await output(p, "seatWt1"), "—");
  assert.equal(await stored(p), null);
  await field(p, "pick1").selectOption("unknown");
  await p.reload();
  assert.equal(await output(p, "zeroWt"), "2,688.0");
  assert.equal(await field(p, "fuel").inputValue(), "54.0");
});

test("reset invalidates older failed edits even when the flight key is absent again", async (t) => {
  const p = await setup(t);
  await tab(p, "balance");
  await field(p, "pick0").selectOption("once");
  await field(p, "name0").fill("前の便");
  await failWrite(p);
  const other = await p.context().newPage();
  await other.goto(url);
  await field(other, "dep").selectOption("RJFM");
  await reset(other);
  await field(p, "fuel").fill("55");
  await other.reload();
  await tab(other, "balance");
  assert.equal(await field(other, "pick0").inputValue(), "");
});

test("a forecast selection across 15:00 JST cannot invalidate the flight", async (t) => {
  const p = await setup(t);
  await p.clock.setFixedTime(new Date("2030-06-01T05:59:59Z"));
  await p.route("https://kyushu-wx.yuto24.com/**", (r) => r.fulfill({ json: {
    date_jst: "2030-06-01", forecasts: [{ airport: "RJFM", time: "0900", wind: "09004",
      temp: 10, rwy: "09", qnh: "2992", model_run_utc: "2030-06-01T00:00:00Z" }],
  } }));
  await field(p, "date").fill("2030-06-01");
  await field(p, "dep").selectOption("RJFM");
  await p.click("[data-refresh-wx]");
  await p.waitForSelector('[data-wx-time="dep"]:enabled');
  await p.clock.setFixedTime(new Date("2030-06-01T06:00:00Z"));
  await p.selectOption('[data-wx-time="dep"]', "0900");
  await p.reload();
  assert.equal(await field(p, "dep").inputValue(), "RJFM");
  assert.equal(await p.inputValue('[data-wx-time="dep"]'), "");
});
