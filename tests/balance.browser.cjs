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

  const note = page.locator(".envelopeNote");
  const details = page.locator("#balanceDetails");
  const toggle = note.locator("summary");
  assert.equal(await details.isVisible(), false);
  await toggle.click();
  assert.equal(await details.isVisible(), true);
  for (const fuel of ["49.999999", "50", "50.000001"]) {
    await field("fuel").fill(fuel);
    await field("fuel").blur();
    assert.deepEqual(await page.locator(".total.takeoff [data-out]").allTextContents(),
      ["2,900.0", "429.49", "148.1"]);
    const outside = fuel === "50.000001";
    assert.equal(await message.isVisible(), outside);
    assert.equal(await page.locator(".total.takeoff.exceeded").count(), Number(outside));
    assert.match(await details.innerText(), outside ? /後方限界を超過/ : /限界超過なし/);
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
  const reference = page.locator("#chart polygon.excelReference");
  const polygon = page.locator("#chart polygon:not(.excelReference)");
  assert.equal(await reference.count(), 1);
  assert.equal(await reference.getAttribute("fill"), "none");
  assert.notEqual(await reference.evaluate(p => getComputedStyle(p).strokeDasharray), "none");
  assert.equal(await reference.evaluate(p => p.nextElementSibling.matches("polygon:not(.excelReference)")), true);
  const original = await reference.getAttribute("points");
  // Invert the chart axes to compare the complete closed series with Excel N11:O16.
  const vertices = p => {
    const { width, height } = p.ownerSVGElement.viewBox.baseVal;
    return Array.from(p.points, ({ x, y }) => [
      +(136 + (x - 48) * 14 / (width - 70)).toFixed(4),
      +(3700 - (y - 26) * 1700 / (height - 72)).toFixed(2),
    ]);
  };
  const excel = [[137.8, 2100], [139.1, 2700], [143.2, 3600], [148.2, 3600], [148.2, 2100]];
  assert.deepEqual(await reference.evaluate(vertices), excel);
  assert.match(await page.locator("#excelKey").innerText(), /旧Excel（比較専用）/);
  assert.equal(await polygon.count(), 1);
  assert.equal(await polygon.evaluate(p => getComputedStyle(p).stroke), "rgb(109, 40, 217)");
  assert.equal(await polygon.getAttribute("fill"), "none");
  assert.doesNotMatch(await page.locator(".chartPanel").innerText(), /補間|Max Zero Fuel/);
  assert.match(await note.innerText(), /離陸時の 2,200〜3,600 lb.*図6-4.*線形補間.*図2-1.*曲が.*折れ/);
  assert.match(await note.innerText(), /指数 × 1,000 ÷ 重量.*丸める前/);
  assert.match(await note.innerText(), /旧Excel.*148.2 in.*比較専用.*判定には使いません/);
  assert.match(await details.innerText(), /3,450 lb.*493.35.*前方限界を超過.*補間せず/s);
  const chart = await page.locator(".chartPanel").boundingBox();
  assert.ok((await note.boundingBox()).y >= chart.y + chart.height);
  // The very same point is outside the takeoff outline but inside the landing outline.
  for (const [phase, label, inside] of [["landing", "Landing", true], ["zero", "Z/F", false], ["takeoff", "T.O", false]]) {
    await page.click('[data-phase="' + phase + '"]');
    assert.equal(await page.locator("#envelopeKey").textContent(), label + " Envelope");
    assert.equal(await reference.count(), Number(phase === "takeoff"));
    assert.equal(await page.locator("#excelKey").isVisible(), phase === "takeoff");
    assert.equal(await details.locator("table").count(), phase === "takeoff" ? 2 : 0);
    if (phase === "landing") {
      assert.deepEqual(await polygon.evaluate(vertices), [...excel.slice(0, 3), [148.1, 3600], [148.1, 2700], [148.1, 2100]]);
      assert.match(await details.innerText(), /3,390 lb.*図2-1/s);
    }
    if (phase === "zero") assert.match(await details.innerText(), /3,150 lb.*3,400 lb/s);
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
  await page.click('[data-phase="landing"]');
  assert.match(await details.innerText(), /入力が不足/);
  assert.doesNotMatch(await details.innerText(), /判定/);
  await toggle.click();
  assert.equal(await details.isVisible(), false);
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
  await page.locator(".envelopeNote summary").click();
  for (const [fuel, outside] of [["48", false], ["49", true], ["51", true], ["48", false]]) {
    await field("fuel").fill(fuel);
    await field("fuel").blur();
    const inside = await page.locator("#chart").evaluate(svg => {
      const marker = svg.querySelector('[data-point="takeoff"]');
      const point = new DOMPoint(marker.cx.baseVal.value, marker.cy.baseVal.value);
      return [...svg.querySelectorAll("polygon")].map(p => p.isPointInFill(point));
    });
    assert.deepEqual(inside, [true, !outside]);
    assert.equal(await page.locator(".total.takeoff.exceeded").count(), Number(outside));
    const details = page.locator("#balanceDetails");
    if (fuel === "49") {
      assert.match(await details.innerText(), /3,348 lb.*495.7756.*148.081123 in.*後方限界を超過/s);
      assert.deepEqual(await details.locator("tbody tr").evaluateAll(rows =>
        rows.map(row => Array.from(row.cells, cell => cell.textContent))), [
        ["3,300", "469", "489"], ["3,350", "477", "496"], ["3,348（補間）", "476.68", "495.72"],
        ["図6-4 換算", "142.377539", "148.064516"], ["図2-1", "142.052", "148.1"],
        ["共通範囲（紫線）", "142.377539", "148.064516"],
      ]);
      assert.match(await details.innerText(), /補間率.*96%/);
    } else if (fuel === "51") {
      // Inside Excel even though the CG also exceeds the Fig. 2-1 aft limit.
      assert.match(await details.innerText(), /3,360 lb.*148.105.*後方限界を超過/s);
    } else {
      assert.match(await details.innerText(), /3,342 lb.*限界超過なし/s);
    }
    assert.equal(await page.locator(".total.exceeded").count(), fuel === "51" ? 2 : Number(outside));
    if (outside) assert.match(await page.locator("#inlineMessage").innerText(), /Takeoff Condition　後方限界を超過/);
  }
  assert.deepEqual(errors, []);
});
