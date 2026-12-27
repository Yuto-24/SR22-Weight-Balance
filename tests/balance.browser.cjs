"use strict";

const { test } = require("node:test");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { createServer } = require("../server.cjs");

async function openBrowser(t) {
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
  const field = key => page.locator('[data-k="' + key + '"]');
  async function start() {
    await page.goto("http://127.0.0.1:" + server.address().port + "/wb/?view=input");
    await field("taxi").selectOption("no");
    await field("burn").fill("10");
    await page.click('nav [data-go="balance"]');
  }
  return { page, field, start, errors };
}

test("W&B shows excursions and incomplete rows without certifying a flight", async (t) => {
  const { page, field, start, errors } = await openBrowser(t);
  // With the placeholder seat and default bags, 50 gal gives 2900 lb at 148.1 in.
  await page.route("**/aircraft.js", route => route.fulfill({
    contentType: "text/javascript",
    body: 'const aircraft = [{code: "TEST", empty: 2378, index: 347.809}, {code: "DEMO", empty: 2928, index: 411.669}];',
  }));
  await start();
  const message = page.locator("#inlineMessage");
  async function checkNoApproval() {
    assert.doesNotMatch(await page.locator("main").ariaSnapshot(), /適合|飛行可|運航可|合格|✓|✅/);
  }
  await field("code").selectOption("TEST");
  await field("pick0").selectOption("unknown");

  for (const fuel of ["49.999999", "50", "50.000001"]) {
    await field("fuel").fill(fuel);
    await field("fuel").blur();
    assert.deepEqual(await page.locator(".total.takeoff [data-out]").allTextContents(),
      ["2,900.0", "429.49", "148.1"]);
    const outside = fuel === "50.000001";
    assert.equal(await message.isVisible(), outside);
    assert.equal(await page.locator(".total.takeoff.exceeded").count(), Number(outside));
    if (outside) assert.match(await message.innerText(), /Takeoff Condition　後方限界を超過/);
    assert.equal(await page.locator('[data-point="takeoff"]').count(), 1);
    assert.equal(await page.locator('[data-point="landing"]').count(), 1);
    await checkNoApproval();
  }

  await field("code").selectOption("DEMO");
  await field("fuel").fill("50");
  await field("fuel").blur();
  assert.deepEqual(await page.locator(".total.takeoff [data-out]").allTextContents(),
    ["3,450.0", "493.35", "143.0"]);
  assert.match(await message.innerText(), /Takeoff Condition　前方限界を超過/);
  assert.equal(await page.locator(".total.exceeded").count(), 1);
  const reference = page.locator("#chart polygon.figure21");
  const polygon = page.locator("#chart polygon:not(.figure21)");
  assert.equal(await reference.count(), 1);
  assert.equal(await reference.getAttribute("fill"), "none");
  assert.notEqual(await reference.evaluate(p => getComputedStyle(p).strokeDasharray), "none");
  assert.equal(await reference.evaluate(p => p.nextElementSibling.matches("polygon:not(.figure21)")), true);
  const original = await reference.getAttribute("points");
  assert.equal(await polygon.count(), 1);
  assert.equal(await polygon.evaluate(p => getComputedStyle(p).stroke), "rgb(109, 40, 217)");
  assert.equal(await polygon.getAttribute("fill"), "none");
  assert.doesNotMatch(await page.locator(".chartPanel").innerText(), /補間|Max Zero Fuel/);
  const note = page.locator(".envelopeNote");
  assert.match(await note.innerText(), /離陸時.*2,200〜3,600 lb.*図2-1.*図6-4/);
  assert.match(await note.innerText(), /線形補間.*指数 × 1,000 ÷ 重量.*曲が.*折れ/s);
  const chart = await page.locator(".chartPanel").boundingBox();
  assert.ok((await note.boundingBox()).y >= chart.y + chart.height);
  // The very same point is outside the takeoff outline but inside the landing outline.
  for (const [phase, label, inside] of [["landing", "Landing", true], ["zero", "Z/F", false], ["takeoff", "T.O", false]]) {
    await page.click('[data-phase="' + phase + '"]');
    assert.equal(await page.locator("#envelopeKey").textContent(), label + " Envelope");
    assert.equal(await reference.count(), Number(phase === "takeoff"));
    if (phase === "landing") assert.equal(await polygon.getAttribute("points"), original);
    if (phase === "takeoff") assert.equal(await reference.getAttribute("points"), original);
    assert.equal(await polygon.evaluate(p => {
      const marker = document.querySelector('[data-point="takeoff"]');
      return p.isPointInFill(new DOMPoint(marker.cx.baseVal.value, marker.cy.baseVal.value));
    }), inside);
  }
  await checkNoApproval();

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

test("the bundled fleet places takeoff between the dotted and purple outlines", async (t) => {
  const { page, field, start, errors } = await openBrowser(t);
  await start();
  // Use the app's aircraft.js without intercepting it. Only the load is synthetic.
  await field("code").selectOption("74MD");
  await field("pick0").selectOption("unknown");
  for (const i of [2, 3]) {
    await field("pick" + i).selectOption("once");
    await field("seat" + i).fill("255");
  }
  for (const [fuel, outside] of [["48", false], ["49", true], ["48", false]]) {
    await field("fuel").fill(fuel);
    await field("fuel").blur();
    const inside = await page.locator("#chart").evaluate(svg => {
      const marker = svg.querySelector('[data-point="takeoff"]');
      const point = new DOMPoint(marker.cx.baseVal.value, marker.cy.baseVal.value);
      return [...svg.querySelectorAll("polygon")].map(p => p.isPointInFill(point));
    });
    assert.deepEqual(inside, [true, !outside]);
    assert.equal(await page.locator(".total.takeoff.exceeded").count(), Number(outside));
    assert.equal(await page.locator(".total.exceeded").count(), Number(outside));
    if (outside) assert.match(await page.locator("#inlineMessage").innerText(), /Takeoff Condition　後方限界を超過/);
  }
  assert.deepEqual(errors, []);
});
