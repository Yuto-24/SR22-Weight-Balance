const test = require("node:test");
const assert = require("node:assert/strict");
const { calculate } = require("../web/balance.js");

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
  assert.deepEqual(run({ bag: 130, fuel: 92 }).warnings, []);
  assert.equal(run({ bag: 130.01, fuel: 92.01 }).warnings.length, 2);
  assert.equal(run({ seat2: 100 }).rows[3].index, 407.45);
});

test("invalid and missing inputs cannot silently become zero", () => {
  for (const key of Object.keys(input)) assert.throws(() => run({ [key]: "" }));
  for (const value of [0, -1, "0x12", "NaN", Infinity, "1e2", "1.0000001"]) {
    assert.throws(() => run({ empty: value }));
  }
});

// One synthetic front occupant contributes 14.35, with no other load.
function point(weight, cg, delta = 0, phase = "takeoff") {
  return run({
    empty: (weight - 100).toFixed(6),
    index: ((weight * cg) / 1000 - 14.35 + delta).toFixed(6),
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
    "forward and aft edges at " +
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
test("no extrapolation or unqualified zero-fuel weight", () => {
  assert.match(point(2099.99, 144).issues[0], /重量範囲外/);
  assert.match(point(3600.01, 144).issues[0], /重量範囲外/);
  assert.deepEqual(point(3400, 144, 0, "zero").issues, []);
  assert.match(point(3400.01, 144, 0, "zero").issues[0], /3,400/);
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
