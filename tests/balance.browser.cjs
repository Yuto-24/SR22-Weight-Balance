"use strict";

const { test } = require("node:test");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { createServer } = require("../server.cjs");

test("W&B shows excursions and incomplete rows without certifying a flight", async (t) => {
  const server = createServer().listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("https://kyushu-wx.yuto24.com/**", route => route.fulfill({ status: 503 }));
  // With the placeholder seat and default bags, 50 gal gives 3000 lb at 148.1 in.
  await page.route("**/aircraft.js", route => route.fulfill({
    contentType: "text/javascript",
    body: 'const aircraft = [{code: "TEST", empty: 2478, index: 362.619}];',
  }));
  await page.goto("http://127.0.0.1:" + server.address().port + "/wb/?view=input");
  const field = key => page.locator('[data-k="' + key + '"]');
  const message = page.locator("#inlineMessage");
  async function checkNoApproval() {
    assert.doesNotMatch(await page.locator("main").ariaSnapshot(), /適合|飛行可|運航可|合格|✓|✅/);
  }
  await field("taxi").selectOption("no");
  await field("burn").fill("10");
  await page.click('nav [data-go="balance"]');
  await field("code").selectOption("TEST");
  await field("pick0").selectOption("unknown");

  for (const fuel of ["49.999999", "50", "50.000001"]) {
    await field("fuel").fill(fuel);
    await field("fuel").blur();
    assert.deepEqual(await page.locator(".total.takeoff [data-out]").allTextContents(),
      ["3,000.0", "444.30", "148.1"]);
    const outside = fuel === "50.000001";
    assert.equal(await message.isVisible(), outside);
    assert.equal(await page.locator(".total.takeoff.exceeded").count(), Number(outside));
    if (outside) assert.match(await message.innerText(), /Takeoff Condition　後方限界を超過/);
    assert.equal(await page.locator('[data-point="takeoff"]').count(), 1);
    assert.equal(await page.locator('[data-point="landing"]').count(), 1);
    await checkNoApproval();
  }

  await field("fuel").fill("9");
  assert.match(await message.innerText(), /消費量が搭載燃料を超え/);
  assert.deepEqual(await page.locator(".total.landing [data-out]").allTextContents(),
    ["—", "—", "—"]);
  assert.equal(await page.locator('[data-point="takeoff"]').count(), 1);
  assert.equal(await page.locator('[data-point="landing"]').count(), 0);
  await checkNoApproval();
  await page.selectOption("#flightLeg", "2");
  assert.match(await message.innerText(), /第1レグ/);
  assert.deepEqual(await page.locator(".total [data-out]").allTextContents(), Array(12).fill("—"));
  await checkNoApproval();
  assert.deepEqual(errors, []);
});
