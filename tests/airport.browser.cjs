"use strict";

// Optional end-to-end check using a locally installed Playwright and Chromium.
const { test } = require("node:test");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { createServer } = require("../server.cjs");

test("the reciprocal overlay adds two rows without replacing the active runway", async (t) => {
  const server = createServer().listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(5000);
  await page.route("https://kyushu-wx.yuto24.com/**", (route) =>
    route.fulfill({ status: 503 }));
  await page.goto("http://127.0.0.1:" + server.address().port + "/wb/?view=input");
  assert.ok(await page.getByText("運航使用不可", { exact: true }).isVisible());

  const field = (key) => page.locator('[data-k="' + key + '"]');
  const tab = (view) => page.click('nav [data-go="' + view + '"]');
  await field("dep").selectOption("RJFM");
  await page.click("#conditions summary");
  await field("depRWY").selectOption("27");
  await field("depWind").fill("26008");
  await field("depTemp").fill("23");
  await field("depQnh").fill("2991");
  await field("taxi").selectOption("yes");
  await field("burn").fill("10");
  await tab("balance");
  await field("code").selectOption({ index: 1 });
  await field("pick0").selectOption("unknown");
  await tab("airport");

  const toggle = page.locator("#toggleReverse");
  const lines = page.locator("#lanes .lane");
  assert.equal(await page.locator(".runwayLine select, #toggleOverlay, .stripChoice").count(), 0);
  assert.equal(await lines.count(), 2);
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
  assert.equal(await lines.count(), 4);
  const actual = await lines.evaluateAll((nodes) =>
    nodes.map((el) => [el.dataset.rwy, el.classList.contains("land")]));
  assert.deepEqual(actual, [["27", false], ["27", true], ["09", false], ["09", true]]);
  assert.deepEqual(await page.locator("#distanceRows strong").allTextContents(),
    await page.locator(".flightPerf tbody tr td:last-child").allTextContents());
  const before = await lines.evaluateAll((nodes) => nodes.map((el) => el.style.cssText));
  await field("oppIntersection").selectOption("N2");
  const after = await lines.evaluateAll((nodes) => nodes.map((el) => el.style.cssText));
  assert.deepEqual(before.map((style, i) => style !== after[i]), [false, false, true, false]);
  await toggle.click();
  assert.equal(await lines.count(), 2);
  assert.equal(await page.locator(".runwayLine strong").innerText(), "27");
  await toggle.click();
  assert.equal(await field("oppIntersection").inputValue(), "N2");
  await tab("input");
  assert.equal(await field("depRWY").inputValue(), "27");
  assert.deepEqual(errors, []);
});
