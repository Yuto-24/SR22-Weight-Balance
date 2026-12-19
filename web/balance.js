// Decimal inputs use millionths. Keep weight and moment exact through the CG comparison.
"use strict";
const Balance = (() => {
  const scale = 1000000n;
  const number = (n) => Number(n) / Number(scale);
  const limits = [
    [137.8, 2100],
    [139.1, 2700],
    [143.2, 3600],
    [148.1, 3600],
    [148.1, 2100],
  ];
  const phases = {
    ramp: "ランプ",
    takeoff: "離陸",
    landing: "着陸",
    zero: "燃料なし",
  };

  function position(weight, moment10, phase) {
    const issues = [];
    if (phase === "zero" && weight > 3400n * scale)
      issues.push("燃料なし重量が 3,400 lb 超");
    if (weight < 2100n * scale || weight > 3600n * scale) {
      issues.push("図の重量範囲外");
    } else {
      // Fig. 2-1, piecewise forward boundary in tenths of an inch.
      const [start, arm, span, rise] =
        weight <= 2700n * scale
          ? [2100n, 1378n, 600n, 13n]
          : [2700n, 1391n, 900n, 41n];
      const width = span * scale;
      const forward = arm * width + rise * (weight - start * scale);
      if (moment10 * width < weight * forward) issues.push("前方限界を超過");
      if (moment10 > weight * 1481n) issues.push("後方限界を超過");
    }
    return {
      phase,
      weight: number(weight),
      index: number(moment10) / 10000,
      cg: Number(moment10) / (10 * Number(weight)),
      issues,
    };
  }

  function calculate(data) {
    function decimal(key, label, positive = false) {
      const text = String(data[key] ?? "").trim();
      if (!text) throw Error(label + "を入力してください。");
      if (!/^\d{1,6}(\.\d{1,6})?$/.test(text)) {
        throw Error(
          label +
            "は半角の非負の数値で入力してください（整数・小数各6桁以内）。",
        );
      }
      const [whole, fraction = ""] = text.split(".");
      const value = BigInt(whole) * scale + BigInt(fraction.padEnd(6, "0"));
      if (positive && !value)
        throw Error(label + "は 0 より大きい値が必要です。");
      return value;
    }
    const empty = decimal("empty", "基本空虚重量", true);
    const index = decimal("index", "基本空虚モーメント / 1,000", true);
    const seats = ["前席左", "前席右", "後席左", "後席右"].map((label, i) =>
      decimal("seat" + i, label, i === 0),
    );
    const count = seats.filter(Boolean).length;
    const bag =
      data.bagMode === "sheet"
        ? 49n * scale + BigInt(count) * 2500000n
        : decimal("bag", "荷物重量");
    const load = decimal("fuel", "搭載燃料");
    if (!["yes", "no"].includes(data.taxi))
      throw Error("始動・地上走行の有無を選んでください。");
    const taxi = data.taxi === "yes" ? 9n * scale : 0n;
    let burn;
    if (String(data.burn ?? "").trim()) {
      burn = (decimal("burn", "飛行消費量") / 100000n) * 100000n;
    } else {
      const hours = decimal("hours", "飛行消費量、または飛行時間の時");
      const minutes = decimal("minutes", "飛行時間の分");
      if (minutes >= 60n * scale || minutes % scale || hours % scale)
        throw Error("時間は整数、分は 0〜59 の整数で入力してください。");
      burn = (((hours * 60n + minutes) * 165n) / (60n * scale)) * 100000n;
    }
    if (taxi + burn * 6n > load * 6n)
      throw Error("地上と飛行の消費量が搭載燃料を超えています。");
    const front = seats[0] + seats[1],
      rear = seats[2] + seats[3];
    const baggage = (bag / scale) * scale;
    const zero = empty + front + rear + baggage;
    // Moment in tenths of lb·in, scaled. H8 already holds the moment index.
    const base =
      index * 10000n + front * 1435n + rear * 1800n + baggage * 2080n;
    const fuel = load * 6n;
    const remaining = fuel - taxi - burn * 6n;
    const amounts = {
      ramp: fuel,
      takeoff: fuel - taxi,
      landing: remaining,
      zero: 0n,
    };
    const rows = Object.keys(phases).map((phase) => {
      const weight = zero + amounts[phase];
      const moment10 = base + amounts[phase] * 1549n;
      return position(weight, moment10, phase);
    });
    const warnings = [];
    if (bag > 130n * scale) warnings.push("荷物が 130 lb 超（切り捨て前）");
    if (load > 92n * scale) warnings.push("搭載燃料が 92 US gal 超");
    return {
      rows,
      warnings,
      count,
      front: number(front),
      rear: number(rear),
      bag: number(baggage),
      burn: number(burn),
      remaining: number(remaining) / 6,
      taxi: number(taxi),
    };
  }
  return { calculate, limits, phases };
})();
if (typeof module !== "undefined") module.exports = Balance;
