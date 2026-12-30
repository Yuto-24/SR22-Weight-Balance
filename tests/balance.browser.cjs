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
  const base = "http://127.0.0.1:" + server.address().port + "/wb/";
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("https://kyushu-wx.yuto24.com/**", route => route.fulfill({ status: 503 }));
  const field = key => page.locator('[data-k="' + key + '"]');
  async function start() {
    await page.goto(base + "?view=input");
    await field("taxi").selectOption("no");
    await field("burn").fill("10");
    await page.click('nav [data-go="balance"]');
  }
  return { page, field, start, errors, base };
}

test("takeoff explains both envelopes before an aircraft or load is selected", async t => {
  const { page, field, base, errors } = await openBrowser(t);
  await page.goto(base + "?view=takeoff");
  assert.equal(await field("code").inputValue(), "");
  const reason = page.locator("#limitReason");
  assert.equal(await reason.locator("summary").innerText(), "2つの限界線が一致しない理由");
  assert.equal(await reason.locator("p").first().isVisible(), true);
  const text = await reason.innerText();
  assert.match(text, /なぜ点線は曲がる？.*図6-4（点線）.*50 lb.*直線で補間.*指数 × 1,000 ÷ 重量.*点線は曲がります/s);
  assert.match(text, /なぜ実線と点線は一致しない？.*補間が不要.*指数差が最大の3,450 lb.*図2-1（実線）.*491\.68.*図6-4（点線）.*494.*明記されていません/s);
  assert.match(text, /離陸時の2,200〜3,600 lb.*共通範囲.*外挿なし.*148\.1 in.*未確認/s);
  assert.doesNotMatch(text, /3,025 lb/);
  assert.equal(await reason.locator("p").count(), 3);
  assert.equal(await page.locator("#chart polygon.momentReference").isVisible(), true);
  assert.equal(await page.locator("#chart polygon:not(.momentReference)").isVisible(), true);
  assert.equal(await page.locator("#chart circle").count(), 0);
  assert.equal(await page.locator("#balanceDetails").isVisible(), false);
  await reason.locator("summary").click();
  assert.equal(await reason.locator("p").first().isVisible(), false);
  await reason.locator("summary").click();
  await page.click('[data-phase="landing"]');
  assert.equal(await page.locator("#chart .momentReference").count(), 0);
  await page.click('[data-phase="takeoff"]');
  assert.equal(await page.locator("#chart .momentReference").count(), 1);
  assert.equal(await reason.innerText(), text);
  assert.deepEqual(errors, []);
});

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

  const note = page.locator("#calculationNote");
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
  const reference = page.locator("#chart polygon.momentReference");
  const polygon = page.locator("#chart polygon:not(.momentReference)");
  assert.equal(await reference.count(), 1);
  assert.equal(await reference.getAttribute("fill"), "none");
  assert.notEqual(await reference.evaluate(p => getComputedStyle(p).strokeDasharray), "none");
  assert.equal(await reference.evaluate(p => p.nextElementSibling.matches("polygon:not(.momentReference)")), true);
  const original = await reference.getAttribute("points");
  // Invert the chart axes to verify the two independent source envelopes.
  const vertices = p => {
    const { width, height } = p.ownerSVGElement.viewBox.baseVal;
    return Array.from(p.points, ({ x, y }) => [
      +(136 + (x - 48) * 14 / (width - 70)).toFixed(4),
      +(3700 - (y - 26) * 1700 / (height - 72)).toFixed(2),
    ]);
  };
  const figure = [[137.8, 2100], [139.1, 2700], [143.2, 3600], [148.1, 3600], [148.1, 2700], [148.1, 2100]];
  const limits = await reference.evaluate(vertices);
  assert.equal(limits.length, 2802);
  assert.deepEqual(limits[0], [138.1818, 2200]);
  assert.deepEqual(limits.at(-1), [148.1818, 2200]);
  assert.equal(limits[1400][1], 3600);
  assert.equal(limits[1401][1], 3600);
  assert.deepEqual(await polygon.evaluate(vertices), figure);
  assert.match(await page.locator("#momentKey").innerText(), /図6-4 モーメント限界（FS換算）/);
  assert.equal(await polygon.count(), 1);
  assert.equal(await polygon.evaluate(p => getComputedStyle(p).stroke), "rgb(109, 40, 217)");
  assert.equal(await polygon.getAttribute("fill"), "none");
  assert.doesNotMatch(await page.locator(".chartPanel").innerText(), /補間|Max Zero Fuel/);
  assert.match(await note.innerText(), /指数 × 1,000 ÷ 重量.*丸める前/);
  assert.match(await details.innerText(), /3,450 lb.*493.35.*前方限界を超過.*補間せず/s);
  const chart = await page.locator(".chartPanel").boundingBox();
  assert.ok((await note.boundingBox()).y >= chart.y + chart.height);
  // The takeoff point is inside Fig. 2-1 but outside the separate moment envelope.
  for (const [phase, label, inside] of [["landing", "Landing", true], ["zero", "Z/F", false], ["takeoff", "T.O", true]]) {
    await page.click('[data-phase="' + phase + '"]');
    assert.equal(await page.locator("#envelopeKey").textContent(), label + " 図2-1 重心限界");
    assert.equal(await reference.count(), Number(phase === "takeoff"));
    assert.equal(await page.locator("#momentKey").isVisible(), phase === "takeoff");
    assert.equal(await details.locator("table").count(), phase === "takeoff" ? 2 : 0);
    if (phase === "landing") {
      assert.deepEqual(await polygon.evaluate(vertices), figure);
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
  await page.locator("#calculationNote summary").click();
  for (const [fuel, outside] of [["48", false], ["49", true], ["51", true], ["48", false]]) {
    await field("fuel").fill(fuel);
    await field("fuel").blur();
    const inside = await page.locator("#chart").evaluate(svg => {
      const marker = svg.querySelector('[data-point="takeoff"]');
      const point = new DOMPoint(marker.cx.baseVal.value, marker.cy.baseVal.value);
      return [...svg.querySelectorAll("polygon")].map(p => p.isPointInFill(point));
    });
    assert.deepEqual(inside, [!outside, fuel !== "51"]);
    assert.equal(await page.locator(".total.takeoff.exceeded").count(), Number(outside));
    const details = page.locator("#balanceDetails");
    if (fuel === "49") {
      assert.match(await details.innerText(), /3,348 lb.*495.7756.*148.081123 in.*後方限界を超過/s);
      assert.deepEqual(await details.locator("tbody tr").evaluateAll(rows =>
        rows.map(row => Array.from(row.cells, cell => cell.textContent))), [
        ["3,300", "469", "489"], ["3,350", "477", "496"], ["3,348（補間）", "476.68", "495.72"],
        ["図6-4 換算", "142.377539", "148.064516"], ["図2-1", "142.052", "148.1"],
        ["共通範囲（判定）", "142.377539", "148.064516"],
      ]);
      assert.match(await details.innerText(), /補間率.*96%/);
    } else if (fuel === "51") {
      // Outside both plotted limits.
      assert.match(await details.innerText(), /3,360 lb.*148.105.*後方限界を超過/s);
    } else {
      assert.match(await details.innerText(), /3,342 lb.*限界超過なし/s);
    }
    assert.equal(await page.locator(".total.exceeded").count(), fuel === "51" ? 2 : Number(outside));
    if (outside) assert.match(await page.locator("#inlineMessage").innerText(), /Takeoff Condition　後方限界を超過/);
  }
  assert.deepEqual(errors, []);
});
