"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { chromium, webkit, devices } = require("playwright");
const { createServer } = require("../server.cjs");
const { airports } = require("../web/performance.js");
const assets = require("../pages/assets.json");

const preview = "http://127.0.0.1:" + Number(process.env.WB_PREVIEW_PORT || 15315);
const wx = "https://kyushu-wx.yuto24.com/airports/latest.json";

async function legacyServer(t) {
  const server = createServer().listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  return "http://127.0.0.1:" + server.address().port;
}

test("Pages responses match Node for all assets, redirects, errors and methods", async t => {
  const legacy = await legacyServer(t);
  async function compare(path, method = "GET") {
    const [before, after] = await Promise.all([legacy, preview].map(origin =>
      fetch(origin + path, { method, redirect: "manual" })));
    assert.equal(after.status, before.status, path);
    for (const key of ["content-type", "cache-control", "content-security-policy",
      "referrer-policy", "x-content-type-options", "allow", "location"]) {
      assert.equal(after.headers.get(key), before.headers.get(key), path + " " + key);
    }
    const bytes = async res => Buffer.from(await res.arrayBuffer());
    assert((await bytes(before)).equals(await bytes(after)), path);
  }
  assert.equal(Object.keys(assets).length, 22);
  for (const name of Object.keys(assets)) {
    await compare("/wb/" + name);
    await compare("/wb/" + name, "HEAD");
  }
  for (const root of ["/", "/wb"]) {
    await compare(root);
    await compare(root + "?view=airport?x=1");
    await compare(root + "?view=airport%3Fx=1");
    await compare(root + "?x=1?ignored&view=airport");
    for (const view of ["input", "balance", "airport", "help", "settings", "takeoff", "landing", "other"]) {
      await compare(root + "?view=" + view);
      await compare(root + "?view=" + view + "&view=input&x=1");
    }
  }
  for (const path of ["/wb/", "/wb/?view=airport", "/wb/unknown", "/_worker.js",
    "/wb/tests/fixtures/wb-handoff-v1.json", "/wb/charts/RJZZ.png", "/wb/server.cjs", "/wb/app", "/wb2", "/README.md"]) {
    await compare(path);
  }
  await compare("/wb/", "POST");
});

async function checkChartLoading(page) {
  const rjfm = "**/charts/RJFM.png";
  const pending = Promise.withResolvers();
  await page.route(rjfm, async route => {
    await pending.promise;
    await route.fulfill({ status: 503, body: "Unavailable" });
  }, { times: 1 });
  await page.click('nav [data-go="airport"]');
  const status = page.locator('.chartPaper [role="status"]');
  const lane = page.locator("#lanes .lane").first();
  await page.getByText("空港図を読み込み中…").waitFor();
  assert.equal(await lane.isVisible(), false);
  pending.resolve();
  const failed = page.getByText("空港図を読み込めませんでした。");
  await failed.waitFor();
  assert.equal(await lane.isVisible(), false);

  // A successful HTTP response alone does not mean a chart can be drawn.
  await page.route(rjfm, route => route.fulfill({
    status: 200, contentType: "image/png", body: "invalid",
  }), { times: 1 });
  await page.click('[data-end="dep"]');
  await failed.waitFor();
  assert.equal(await lane.isVisible(), false);
  await page.click('[data-end="dep"]');
  await lane.waitFor();
  assert.equal(await status.isVisible(), false);
}

for (const [name, engine, options] of [
  ["PC", chromium, { viewport: { width: 1440, height: 900 } }],
  ["iPad landscape", webkit, devices["iPad (gen 7) landscape"]],
]) {
  test(name + " migration, three legs, runway charts and weather", async t => {
    assert(options);
    const legacy = await legacyServer(t);
    const browser = await engine.launch();
    t.after(() => browser.close());
    const context = await browser.newContext(options);
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.clock.setFixedTime(new Date("2026-02-01T01:00:00Z"));
    let success = true;
    await page.route(wx, route => route.fulfill({
      status: success ? 200 : 503,
      headers: { "Access-Control-Allow-Origin": "*" },
      json: { date_jst: "2026-02-01", forecasts: [{
        airport: "RJFM", time: "1000", rwy: "27", wind: "26008", temp: 23,
        qnh: "2991", model_run_utc: "2026-01-31T21:00:00Z",
      }] },
    }));

    // Serve the old bundle at exactly the same browser origin until cutover.
    const scope = preview + "/wb/**";
    await page.route(scope, async route => {
      const url = route.request().url().replace(preview, legacy);
      await route.fulfill({ response: await route.fetch({ url }) });
    });
    await page.goto(preview + "/wb/?view=settings");
    await page.fill("#personName", "Dummy");
    await page.fill("#personWeight", "150");
    await page.click("#personForm [type=submit]");
    await page.fill("#defaultFuel", "80");
    await page.click("#fuelForm button");
    await page.unroute(scope);
    await page.reload();
    assert.match(await page.innerText("#peopleRows"), /Dummy/);
    assert.equal(await page.inputValue("#defaultFuel"), "80");
    await page.fill("#fixed", "47");
    await page.click("#ruleForm [type=submit]");
    await page.reload();
    assert.equal(await page.inputValue("#fixed"), "47");
    const other = await context.newPage();
    await other.goto(legacy + "/wb/?view=settings");
    assert.doesNotMatch(await other.innerText("#peopleRows"), /Dummy/);
    await other.close();

    const field = key => page.locator('[data-k="' + key + '"]');
    const out = key => page.innerText('[data-out="' + key + '"]');
    const tab = view => page.click('nav [data-go="' + view + '"]');
    await tab("input");
    await field("dep").selectOption("RJFM");
    await page.selectOption('[data-wx-time="dep"]', "1000");
    assert.equal(await field("depWind").inputValue(), "26008");

    success = false;
    await page.reload();
    await field("dep").selectOption("RJFM");
    await page.locator('[data-forecast="dep"]').getByText(/予報を取得できませんでした/).waitFor();
    await field("dest").selectOption("RJFK");
    await field("to2").selectOption("RJFU");
    await field("to3").selectOption("RJFM");
    await page.click("#conditions summary");
    await field("depRWY").selectOption("27");
    await field("depWind").fill("26008");
    await field("depTemp").fill("23");
    await field("depQnh").fill("2991");
    for (const suffix of ["", "2", "3"]) {
      await field(suffix ? "run" + suffix : "taxi").selectOption("yes");
      if (suffix) await page.click("#burnLeg" + suffix + " .methodChoice label:first-child");
      await field("burn" + suffix).fill("10");
    }
    await tab("balance");
    await field("code").selectOption({ index: 1 });
    await field("pick0").selectOption("unknown");
    await tab("input");
    for (const [key, value] of Object.entries({
      loaded2: "68.5", remaining2: "57.0", loaded3: "57.0", remaining3: "45.5",
    })) assert.equal(await out(key), value, key);

    await tab("balance");
    for (const n of ["3", "2", "1"]) {
      await page.selectOption("#flightLeg", n);
      assert.match(await out("landingCg"), /^\d+\.\d$/);
    }
    await checkChartLoading(page);
    const lanes = page.locator("#lanes .lane");
    assert.equal(await lanes.count(), 2);
    await page.click("#toggleReverse");
    assert.deepEqual(await lanes.evaluateAll(rows => rows.map(row => row.dataset.rwy)),
      ["27", "27", "09", "09"]);
    await page.click("#toggleReverse");
    assert.equal(await lanes.count(), 2);
    assert.equal(airports.length, 14);
    for (const code of airports) {
      await tab("input");
      await field("dep").selectOption(code);
      await tab("airport");
      await page.locator('img[alt="' + code + ' 空港チャート全図"]').waitFor();
      const images = page.locator(".mapImage img");
      assert.equal(await images.count(), code === "RJFT" ? 3 : 1);
      assert(await images.evaluateAll(list => list.every(img => img.complete && img.naturalWidth > 0)));
    }
    assert.deepEqual(errors, []);
  });
}
