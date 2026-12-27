const test = require("node:test");
const assert = require("node:assert/strict");
const { calculate, envelope, explain } = require("../web/balance.js");

const input = {
  empty: 2400,
  index: 336,
  seat0: 160,
  seat1: 140,
  seat2: 0,
  seat3: 0,
  bag: 50,
  fuel: 60,
  taxi: "yes",
  burn: 22.99,
};
const run = (changes) => calculate({ ...input, ...changes });

test("all four rows preserve moment precision before CG", () => {
  const expected = [
    ["ramp", 3110, 445.214],
    ["takeoff", 3101, 443.8199],
    ["landing", 2963, 422.4437],
    ["zero", 2750, 389.45],
  ];
  for (const [i, row] of run().rows.entries()) {
    const [phase, weight, index] = expected[i];
    assert.equal(row.phase, phase);
    assert.equal(row.weight, weight);
    assert.ok(Math.abs(row.index - index) < 1e-9);
    assert.ok(Math.abs(row.cg - (index * 1000) / weight) < 1e-9);
  }
});

test("blank and explicit zero use different fuel paths", () => {
  const time = { hours: 1, minutes: 30 };
  assert.equal(run({ ...time, burn: "" }).burn, 24.8);
  assert.equal(run({ ...time, burn: 0 }).burn, 0);
  assert.equal(run({ burn: "23.099999" }).burn, 23.1);
  assert.equal(run({ burn: "23.1" }).burn, 23.1);
  assert.equal(run({ taxi: "no", burn: 60 }).remaining, 0);
  assert.equal(run({ burn: 58.5 }).remaining, 0);
  assert.throws(() => run({ burn: 58.6 }), /超え/);
  assert.throws(() => run({ burn: "", minutes: 60, hours: 1 }));
  assert.throws(() => run({ burn: 0, fuel: 1.49 }));
});

test("baggage, seat count, capacity and untruncated limits", () => {
  assert.equal(run({ bagMode: "sheet", seat1: 0 }).bag, 52);
  assert.equal(run({ bagMode: "sheet", seat2: 50, seat3: 40 }).bag, 59);
  assert.equal(run({ bag: 49.999 }).bag, 50);
  assert.equal(run({ bag: 50 }).bag, 50);
  for (const offset of [-0.000001, 0, 0.000001]) {
    const bag = run({ bag: (130 + offset).toFixed(6) });
    assert.equal(bag.bag, offset > 0 ? 131 : 130);
    assert.deepEqual(bag.warnings, offset > 0 ? ["荷物が 130 lb 超"] : []);
    const fuel = run({ fuel: (92 + offset).toFixed(6) });
    assert.deepEqual(fuel.warnings, offset > 0 ? ["搭載燃料が 92 US gal 超"] : []);
  }
  assert.equal(run({ seat2: 100 }).rows[3].index, 407.45);
});

test("invalid and missing inputs cannot silently become zero", () => {
  for (const key of Object.keys(input)) assert.throws(() => run({ [key]: "" }));
  for (const value of [0, -1, "0x12", "NaN", Infinity, "1e2", "1.0000001"]) {
    assert.throws(() => run({ empty: value }));
  }
});

function point(weight, cg, delta = 0, phase = "landing") {
  return pointAtIndex(weight, (weight * cg) / 1000 + delta, phase);
}

// One synthetic front occupant contributes 14.35, with no other load.
function pointAtIndex(weight, index, phase = "takeoff") {
  return run({
    empty: (weight - 100).toFixed(6),
    index: (index - 14.35).toFixed(6),
    seat0: 100,
    seat1: 0,
    bag: 0,
    fuel: 0,
    taxi: "no",
    burn: 0,
  }).rows.find((row) => row.phase === phase);
}
for (const [weight, cg] of [
  [2100, 137.8],
  [2400, 138.45],
  [2700, 139.1],
  [3150, 141.15],
  [3600, 143.2],
]) {
  test(
    "Fig. 2-1 landing edges at " +
      weight +
      " lb including sub-display excursions",
    () => {
      assert.deepEqual(point(weight, cg).issues, []);
      assert.deepEqual(point(weight, cg, 0.000001).issues, []);
      assert.match(point(weight, cg, -0.000001).issues[0], /前方/);
      assert.deepEqual(point(weight, 148.1).issues, []);
      assert.deepEqual(point(weight, 148.1, -0.000001).issues, []);
      assert.match(point(weight, 148.1, 0.000001).issues[0], /後方/);
      assert.match(point(weight, 148.15).issues[0], /後方/);
    },
  );
}
test("figure weight endpoints and zero-fuel limit are independent before rounding", () => {
  for (const edge of [2100, 3400, 3600]) {
    for (const offset of [-0.000001, 0, 0.000001]) {
      const weight = edge + offset;
      for (const phase of ["ramp", "takeoff", "landing", "zero"]) {
        const row = point(weight, 144, 0, phase);
        assert.equal(row.weight.toFixed(1), edge.toFixed(1));
        const expected = [];
        if (phase === "zero" && weight > 3400) expected.push("燃料なし重量が 3,400 lb 超");
        if (weight < 2100 || weight > 3600) expected.push("図の重量範囲外");
        assert.deepEqual(row.issues, expected, phase + " " + weight);
      }
    }
  }
});

test("a ramp point above the figure can reach its top edge after ground burn", () => {
  const { rows } = run({ empty: 3000, index: 430, bag: 0, fuel: 51.5, burn: 0 });
  assert.deepEqual(rows.map(r => [r.phase, r.weight, r.issues]), [
    ["ramp", 3609, ["図の重量範囲外"]],
    ["takeoff", 3600, []],
    ["landing", 3600, []],
    ["zero", 3300, []],
  ]);
});

test("the Excel chart edge does not replace the 148.1 in comparison", () => {
  for (const cg of [148.199999, 148.2, 148.200001]) {
    assert.deepEqual(point(3000, cg).issues, ["後方限界を超過"]);
  }
});

test("printed Fig. 6-4 indices can fall on either side of Fig. 2-1", () => {
  // The other phases still use the figure, even at a printed weight.
  for (const [weight, min, max, atMin, atMax] of [
    [2700, 375, 400, ["前方限界を超過"], ["後方限界を超過"]],
    [3000, 422, 444, [], []],
    [3450, 494, 511, [], ["後方限界を超過"]],
  ]) {
    for (const delta of [-0.000001, 0, 0.000001]) {
      assert.deepEqual(pointAtIndex(weight, min + delta, "landing").issues, atMin);
      assert.deepEqual(pointAtIndex(weight, max + delta, "landing").issues, atMax);
    }
  }
});

test("takeoff intersects both bounds before rounding, including between rows", () => {
  for (const [w, lo, hi] of [
    [2200, 304, 325.82],
    [2700, 375.57, 399.87],
    [3000, 422, 444],
    [3025, 426, 448],
    [3025.125, 426.02, 448.02],
    [3450, 494, 510.945],
    [3600, 515.52, 533],
  ]) {
    for (const offset of [-0.000001, 0, 0.000001]) {
      assert.deepEqual(pointAtIndex(w, lo + offset).issues, offset < 0 ? ["前方限界を超過"] : []);
      assert.deepEqual(pointAtIndex(w, hi + offset).issues, offset > 0 ? ["後方限界を超過"] : []);
    }
  }
  for (const phase of ["ramp", "zero", "landing"]) {
    for (const index of [425.9, 448.001])
      assert.deepEqual(pointAtIndex(3025, index, phase).issues, []);
  }
  for (const w of [2100, 2199.999999, 2200, 2200.000001])
    assert.deepEqual(point(w, 138.1, 0, "takeoff").issues, w < 2200 ? [] : ["前方限界を超過"]);
});

test("missing taxi or flight burn leaves only calculable phases", () => {
  for (const [field, phases] of [["taxi", ["ramp", "zero"]], ["burn", ["ramp", "takeoff", "zero"]]]) {
    const partial = calculate({ ...input, [field]: "" }, { partial: true });
    assert.ok(partial.incomplete);
    assert.deepEqual(partial.rows.map(row => row.phase), phases);
  }
});

test("takeoff envelope and decisions agree at all 29 knots and every pound between", () => {
  const polygon = envelope("takeoff");
  const top = polygon.findIndex(([, w]) => w === 3600);
  const forward = new Map(polygon.slice(0, top + 1).map(([cg, w]) => [w, cg]));
  const aft = new Map(polygon.slice(top + 1).map(([cg, w]) => [w, cg]));
  const samples = [];
  for (let w = 2200; w <= 3600; w++) {
    const lo = Math.ceil(forward.get(w) * w * 1000 - 1e-6);
    const hi = Math.floor(aft.get(w) * w * 1000 + 1e-6);
    samples.push([w * 1e6, lo, hi]);
    for (const [n, expected] of [[lo - 1, ["前方限界を超過"]], [lo, []], [hi, []], [hi + 1, ["後方限界を超過"]]])
      assert.deepEqual(pointAtIndex(w, n / 1e6).issues, expected, w + " lb, " + n);
  }
  // Independent rational calculation, in millionths. See docs/wb-limits.md.
  const digest = require("node:crypto").createHash("sha256").update(JSON.stringify(samples)).digest("hex");
  assert.equal(digest, "de335f5cc9110108c56e1e53bb0e206abd91b206ba01922a9f65a15be2c5bb52");
});

test("drawn segments stay inside the index limits between integer samples", () => {
  const outline = envelope("takeoff");
  // With a rising forward CG or falling aft CG, a chord between integer
  // samples alone would cross the moment limit. Check both directions.
  for (const [w, bound, forward] of [[3025.5, 426.08, true], [2999.5, 443.93, false]]) {
    const i = outline.findIndex(([, y], j) => j > 0 && (forward
      ? outline[j - 1][1] < w && w <= y
      : outline[j - 1][1] > w && w >= y));
    assert.ok(i > 0);
    const [a, from] = outline[i - 1], [b, to] = outline[i];
    const index = (a + (b - a) * (w - from) / (to - from)) * w / 1000;
    assert.ok(forward ? index >= bound : index <= bound);
    assert.ok(Math.abs(index - bound) < 0.00001);
  }
});

test("fractional marker weight, table entry step and phase ceilings are drawn explicitly", () => {
  const w = 3025.125;
  const outline = envelope("takeoff", w);
  const edges = outline.filter(([, lb]) => lb === w).map(([cg]) => cg * w / 1000);
  assert.equal(edges.length, 2);
  assert.ok(Math.abs(edges[0] - 426.02) < 1e-10);
  assert.ok(Math.abs(edges[1] - 448.02) < 1e-10);
  assert.equal(outline[1][1], 2200);
  assert.equal(outline[2][1], 2200);
  assert.ok(outline[1][0] < outline[2][0]);
  assert.equal(Math.max(...envelope("zero").map(([, lb]) => lb)), 3400);
  assert.equal(Math.max(...envelope("landing").map(([, lb]) => lb)), 3600);
});

test("fuel burn follows the moment equation across the 2700 lb corner", () => {
  // Zero fuel: 2400 lb, index 333.6. Burn 60 gal from 80 gal.
  const flight = { empty: 2100, index: 290.55, bag: 0, fuel: 80, taxi: "no" };
  for (const burn of [0, 29.9, 30, 30.1, 60]) {
    const { rows } = run({ ...flight, burn });
    const landing = rows.find(r => r.phase === "landing");
    const weight = 2880 - 6 * burn;
    assert.equal(landing.weight, weight);
    assert.ok(Math.abs(landing.cg - (407952 - 929.4 * burn) / weight) < 1e-9);
    assert.deepEqual(landing.issues, []);
  }
});

test("both endpoint indices fit the printed rows while an intermediate one falls below", () => {
  // Zero fuel: 3150 lb, index 446.895. Sample one leg at 0, 25 and 50 gal used.
  const flight = { empty: 2850, index: 403.845, bag: 0, fuel: 75, taxi: "no" };
  for (const [burn, weight, index, min, max] of [
    [0, 3600, 516.6, 515, 533],
    [25, 3450, 493.365, 494, 511],
    [50, 3300, 470.13, 469, 489],
  ]) {
    const { rows } = run({ ...flight, burn });
    const row = rows.find(r => r.phase === "landing");
    assert.deepEqual([row.weight, row.index, row.issues], [weight, index, []]);
    assert.equal(row.index < min, burn === 25);
    assert.ok(row.index <= max);
  }
});

test("aircraft reference contains only paired, unique Excel entries", () => {
  const aircraft = require("../web/aircraft.js");
  assert.equal(aircraft.length, 17);
  assert.equal(new Set(aircraft.map((row) => row.code)).size, 17);
  for (const row of aircraft) {
    assert.deepEqual(Object.keys(row).sort(), ["code", "empty", "index"]);
    assert.match(row.code, /^\d{2}[A-Z]{2}$/);
    assert.ok(Number.isFinite(row.empty) && row.empty > 0);
    assert.ok(Number.isFinite(row.index) && row.index > 0);
    const { rows } = run(row);
    assert.equal(rows[3].weight, row.empty + 350);
    assert.ok(Math.abs(rows[3].index - (row.index + 53.45)) < 1e-9);
  }
});

test("balance view separates front and rear occupants from rounded-up baggage", () => {
  const result = run({ seat2: 90, seat3: 110.5, bag: 49.9 });
  assert.equal(result.front, 300);
  assert.equal(result.rear, 200.5);
  assert.equal(result.bag, 50);
  assert.equal(
    result.rows[3].weight,
    input.empty + result.front + result.rear + result.bag,
  );
});

test("details use the bracketing indices even when Fig. 2-1 is tighter", () => {
  for (const [weight, min, max] of [
    [2200, 304, 326], [2750, 383, 407], [2800, 390, 415], [2850, 398, 422],
    [3450, 494, 511], [3500, 501, 519], [3600, 515, 533],
  ]) {
    const detail = explain(pointAtIndex(weight, min));
    assert.deepEqual(detail.lower, { weight, min, max });
    assert.deepEqual(detail.upper, detail.lower);
    assert.deepEqual(detail.indices, [min, max]);
  }
  const { lower, upper, fraction, indices, converted, figure, common } = explain(pointAtIndex(2775.5, 400));
  assert.deepEqual([lower.weight, upper.weight, fraction], [2750, 2800, 0.51]);
  assert.deepEqual(indices, [386.57, 411.08]);
  assert.deepEqual(converted, indices.map(index => index * 1000 / 2775.5));
  assert.ok(figure[0] > converted[0]);
  assert.equal(common[0], figure[0]);
  assert.ok(Math.abs(common[1] - Math.min(figure[1], converted[1])) < 1e-10);
});

test("details do not extrapolate or apply the takeoff table to other phases", () => {
  for (const weight of [2099.999999, 3600.000001])
    assert.deepEqual(explain(pointAtIndex(weight, 400)), {});
  for (const phase of ["zero", "landing", "ramp"])
    assert.deepEqual(explain(pointAtIndex(2700, 400, phase)), { figure: [139.1, 148.1] });
  assert.deepEqual(Object.keys(explain(pointAtIndex(2199.999999, 320))), ["figure"]);
});
