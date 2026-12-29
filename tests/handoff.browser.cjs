"use strict";

const { test } = require("node:test");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { createServer } = require("../server.cjs");
const sample = require("./fixtures/wb-handoff-v1.json");

test("review, retry and apply NavMate data without restoring stale weather or overwriting later legs", async t => {
  const server = createServer().listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width:1024, height:768 } });
  page.setDefaultTimeout(5000);
  const base = "http://127.0.0.1:" + server.address().port + "/wb/";
  const errors = [], external = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.clock.setFixedTime(new Date("2026-09-16T01:00:00Z"));
  await page.route("**/*", route => {
    const url = route.request().url();
    if (url === base+"aircraft.js") return route.fulfill({contentType:"text/javascript",
      body:'const aircraft = [{code:"TEST",empty:2300,index:318}];'});
    if (url.startsWith(base)) return route.continue();
    external.push(url);
    return route.fulfill({headers:{"Access-Control-Allow-Origin":"*"}, json:{
      date_jst:sample.flightDate, forecasts:[{airport:"RJFM", time:"0900", rwy:"27",
        wind:"07005", temp:31, qnh:"3000", model_run_utc:"2026-09-15T12:00:00Z"}],
    }});
  });
  await page.goto(base);
  const field = key => page.locator('[data-k="'+key+'"]');
  const tab = view => page.click('nav [data-go="'+view+'"]');
  const pick = async (p, button="#handoff") => {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click(button)]);
    await chooser.setFiles({name:"navmate-sr22-flight.json", mimeType:"application/json", buffer:Buffer.from(JSON.stringify(p))});
  };
  await tab("balance");
  await field("code").selectOption("TEST");
  await field("pick0").selectOption("unknown");
  await field("fuel").fill("70");
  await tab("input");
  await field("dep").selectOption("RJFM");
  await field("dest").selectOption("RJFS");
  await page.selectOption('[data-wx-time="dep"]', "0900");
  await page.waitForSelector('[data-undo-wx="dep"]');
  await page.click("#conditions summary");
  await field("destQnh").fill("3010");
  await field("destWind").fill("22010");
  await field("burn").fill("25");
  await page.check('[data-method="1"][value="time"]');
  await field("hours").fill("2");
  await field("minutes").fill("30");
  await field("to2").selectOption("RJFO");
  await field("run2").selectOption("no");
  await page.check('[data-method="2"][value="nav"]');
  await field("burn2").fill("10");

  const saved = () => page.evaluate(() => localStorage.getItem("sr22.review.flight.v1"));
  const beforeImport = await saved();
  // A late read must not bring back an earlier file after the user reselects.
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () {
      File.prototype.arrayBuffer = read;
      const bytes = await read.call(this);
      await new Promise(resolve => { window.finishRead = resolve; });
      return bytes;
    };
  });
  await pick({...sample, navBofUsGal:22});
  await page.waitForFunction(() => !!window.finishRead);
  await pick(sample, "#chooseFlight");
  await page.waitForSelector("#burnCheck");
  await page.evaluate(() => window.finishRead());
  assert.match(await page.innerText("#burnCheck"), /NAV B\/O 16 US gal/);
  assert.match(await page.innerText("#preview"), /0 kt/);
  assert.match(await page.innerText("#preview"), /欠測/);
  assert.equal(await field("depWind").inputValue(), "07005");
  assert.equal(await field("burn").inputValue(), "25");
  assert.equal(await page.isDisabled("#applyFlight"), true);
  await page.check("#checkFlight");
  assert.equal(await page.isEnabled("#applyFlight"), true);
  assert.match(await page.innerText("#burnCheck"), /72\.5 US gal/);
  await pick({...sample, version:9}, "#chooseFlight");
  await page.getByText(/未対応のバージョン/).waitFor();
  assert.equal(await page.isDisabled("#applyFlight"), true);
  await page.click("#cancelImport");
  assert.equal(await saved(), beforeImport);
  assert.equal(await field("burn").inputValue(), "25");
  assert.equal(await field("destQnh").inputValue(), "3010");
  await pick({...sample, arrival:{...sample.arrival, icao:"RJFT"}});
  await page.getByText(/後続レグの入力を保護/).waitFor();
  assert.equal(await page.isDisabled("#applyFlight"), true);
  await pick({...sample, navBofUsGal:89}, "#chooseFlight");
  await page.getByText(/搭載燃料を超えています/).waitFor();
  assert.equal(await page.isDisabled("#applyFlight"), true);
  await pick({...sample, navBofUsGal:16.020205}, "#chooseFlight");
  await page.getByText(/0\.1 US gal 単位/).waitFor();
  assert.equal(await page.isDisabled("#applyFlight"), true);
  await pick(sample, "#chooseFlight");
  await page.waitForSelector("#checkFlight");
  assert.equal(await page.isChecked("#checkFlight"), false);
  await page.check("#checkFlight");
  assert.equal(await saved(), beforeImport);
  await page.click("#applyFlight");
  const stored = JSON.parse(await saved());
  assert.deepEqual(stored.seats, JSON.parse(beforeImport).seats);
  assert.equal(stored.weather.dep, undefined);
  assert.equal(stored.fields.burn, "16");
  assert.equal(stored.fields.fuel, "90");
  assert.doesNotMatch(JSON.stringify(stored), /navBofUsGal|etdJst|eteSeconds|navmate\.sr22-flight/);
  await page.reload();
  for (const [key, value] of Object.entries({
    dep:"RJFM", dest:"RJFS", depRWY:"09", destRWY:"29", depWind:"", destWind:"", destQnh:"",
    depQnh:"2978", depTemp:String(sample.departure.oatC.value), hours:"", minutes:"", taxi:"yes", burn:"16",
    to2:"RJFO", burn2:"10", run2:"no",
  })) assert.equal(await field(key).inputValue(), value, key);
  assert.equal(await page.locator("[data-undo-wx]").count(), 0);
  assert.equal(await page.inputValue('[data-wx-time="dep"]'), "");
  assert.equal(await page.innerText('[data-out="loaded2"]'), "72.5");
  assert.equal(await page.innerText('[data-out="remaining2"]'), "62.5");
  await page.click("#conditions summary");
  await field("destQnh").fill("2992");
  await tab("balance");
  assert.equal(await field("code").inputValue(), "TEST");
  assert.equal(await field("pick0").inputValue(), "unknown");
  assert.equal(await field("fuel").inputValue(), "90.0");
  assert.equal(await page.innerText('[data-out="bag"]'), "52.0");
  assert.equal(await page.innerText('[data-out="taxiWt"]'), "-9.0");
  assert.equal(await page.innerText('[data-out="burnWt"]'), "-96.0");
  await tab("input");
  assert.equal(await field("destQnh").inputValue(), "2992");
  await pick({...sample, taxiRunupUsGal:0});
  await page.waitForSelector("#burnCheck");
  assert.match(await page.innerText("#burnCheck"), /NAV B\/O 16 US gal.*残燃料 74 US gal/);
  await page.check("#checkFlight");
  await page.click("#applyFlight");
  await page.reload();
  assert.equal(await field("taxi").inputValue(), "no");
  assert.equal(await page.innerText('[data-out="loaded2"]'), "74.0");
  assert.equal(await field("destQnh").inputValue(), "");
  assert.equal(page.url(), base+"?view=input");
  assert.deepEqual(external, Array(3).fill("https://kyushu-wx.yuto24.com/airports/latest.json"));
  assert.deepEqual(errors, []);
});
