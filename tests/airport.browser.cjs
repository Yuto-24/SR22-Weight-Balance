"use strict";

// Optional end-to-end check using a locally installed Playwright and Chromium.
const { test } = require("node:test");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { createServer } = require("../server.cjs");

async function openFlight(t) {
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
  t.after(() => assert.deepEqual(errors, []));
  return { page, field, tab };
}

test("the reciprocal overlay adds two rows without replacing the active runway", async (t) => {
  const { page, field, tab } = await openFlight(t);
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
});

test("runway changes and unavailable distances preserve all four W&B stages", async (t) => {
  const { page, field, tab } = await openFlight(t);
  const balance = () => page.locator(".load .total [data-out]").evaluateAll((cells) =>
    Object.fromEntries(cells.map((cell) => [cell.dataset.out, cell.textContent])));
  const baseline = await balance();
  assert.equal(Object.keys(baseline).length, 12);
  for (const value of Object.values(baseline)) assert.match(value, /\d/);
  assert.notEqual(baseline.takeoffWt, baseline.landingWt);
  // Compare the active leg's actual rows before display rounding as well.
  const rows = () => page.evaluate(() => result.rows);
  const originalRows = await rows();
  assert.equal(originalRows.length, 4);
  async function checkBalance() {
    assert.deepEqual(await rows(), originalRows);
    await tab("balance");
    assert.deepEqual(await balance(), baseline);
    assert.deepEqual(await rows(), originalRows);
  }

  await tab("input");
  await field("dest").selectOption("RJFK");
  await page.click("#conditions summary");
  await field("destRWY").selectOption("34");
  await field("destWind").fill("34006");
  await field("destTemp").fill("20");
  await field("destQnh").fill("2992");
  await tab("airport");
  const weights = page.locator(".flightPerf tbody tr td:nth-child(6)");
  const totals = page.locator(".flightPerf tbody tr td:last-child");
  const initial = await totals.allTextContents();
  assert.deepEqual(await weights.allTextContents(), Array(4).fill(baseline.takeoffWt));
  for (const value of initial) assert.match(value, /\d/);
  await page.click("#toggleReverse");
  await field("oppIntersection").selectOption("N2");
  assert.deepEqual(await totals.allTextContents(), initial);
  await checkBalance();

  await tab("input");
  await page.click("#conditions summary");
  await field("depRWY").selectOption("09");
  await tab("airport");
  assert.deepEqual(await totals.allTextContents(), [...initial.slice(2), ...initial.slice(0, 2)]);
  await checkBalance();

  await tab("input");
  await page.click("#conditions summary");
  await field("depQnh").fill("");
  await tab("airport");
  assert.deepEqual(await totals.allTextContents(), Array(4).fill("—"));
  assert.match(await page.locator("#laneNote").textContent(), /QNH/);
  assert.equal(await page.locator("#lanes .lane").count(), 0);
  assert.deepEqual(await rows(), originalRows);
  await page.click('[data-end="dest"]');
  assert.deepEqual(await weights.allTextContents(), Array(4).fill(baseline.landingWt));
  for (const value of await totals.allTextContents()) assert.match(value, /\d/);
  await checkBalance();

  // A missing flight burn affects landing weight, while takeoff still has a weight.
  await tab("input");
  await page.click("#conditions summary");
  await field("depQnh").fill("2991");
  await field("burn").fill("");
  await tab("airport");
  await page.click('[data-end="dest"]');
  assert.deepEqual(await totals.allTextContents(), Array(4).fill("—"));
  assert.match(await page.locator("#laneNote").textContent(), /W&B/);
  await page.click('[data-end="dep"]');
  assert.deepEqual(await weights.allTextContents(), Array(4).fill(baseline.takeoffWt));
  for (const value of await totals.allTextContents()) assert.match(value, /\d/);
});

test("current low-weight reciprocal departure uses the primary slope sign (DATA AD17)", async (t) => {
  const { page, field, tab } = await openFlight(t);
  await field("fuel").fill("20");
  await tab("input");
  await field("dep").selectOption("RJFK");
  await field("ac").selectOption("OFF");
  await page.click("#conditions summary");
  await field("depRWY").selectOption("34");
  await field("depWind").fill("00000");
  await field("depTemp").fill("0");
  await field("depQnh").fill("3082");
  await tab("airport");
  await page.click("#toggleReverse");
  // RWY 16 has grade -0.21%, but RWY 34 selects the 22% coefficient.
  assert.equal(await page.locator('[data-distance="2"]').textContent(), "943");
});
