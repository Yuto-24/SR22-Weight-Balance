// Decimal inputs use millionths. Keep weight and moment exact through the CG comparison.
"use strict";
const Balance = (() => {
  const scale = 1000000n;
  const number = (n) => Number(n) / Number(scale);
  const phases = {
    ramp: "ランプ",
    takeoff: "離陸",
    landing: "着陸",
    zero: "燃料なし",
  };

  // Additional takeoff constraints derived from Fig. 6-4. Each segment gives
  // [from lb, through lb, a, b] for moment (lb·in) = a * weight + b.
  // Merge collinear spans and omit spans that cannot tighten Fig. 2-1.
  const forwardSegments = [
    [2200n, 2300n, 140n, -4000n],
    [2300n, 2350n, 160n, -50000n],
    [2350n, 2550n, 140n, -3000n],
    [2550n, 2600n, 160n, -54000n],
    [2600n, 2650n, 140n, -2000n],
    [2650n, 2700n, 120n, 51000n],
    [2900n, 3100n, 160n, -58000n],
    [3100n, 3150n, 140n, 4000n],
    [3150n, 3350n, 160n, -59000n],
    [3350n, 3400n, 140n, 8000n],
    [3400n, 3450n, 200n, -196000n],
    [3450n, 3600n, 140n, 11000n],
  ];
  const aftSegments = [
    [2200n, 2250n, 140n, 18000n],
    [2250n, 2300n, 160n, -27000n],
    [2300n, 2400n, 140n, 19000n],
    [2400n, 2450n, 160n, -29000n],
    [2450n, 2500n, 140n, 20000n],
    [2500n, 2550n, 160n, -30000n],
    [2550n, 2650n, 140n, 21000n],
    [2650n, 2700n, 160n, -32000n],
    [2700n, 2750n, 140n, 22000n],
    [2750n, 2800n, 160n, -33000n],
    [2800n, 2850n, 140n, 23000n],
    [2850n, 2900n, 160n, -34000n],
    [2950n, 3000n, 140n, 24000n],
    [3000n, 3050n, 160n, -36000n],
    [3050n, 3100n, 140n, 25000n],
    [3100n, 3150n, 160n, -37000n],
    [3200n, 3250n, 140n, 26000n],
    [3250n, 3300n, 160n, -39000n],
    [3300n, 3350n, 140n, 27000n],
    [3350n, 3400n, 160n, -40000n],
    [3550n, 3600n, 140n, 29000n],
  ];

  function momentLimit(weight, segments) {
    for (const [from, through, a, b] of segments) {
      if (weight >= from * scale && weight <= through * scale)
        return 10n * (a * weight + b * scale);
    }
    return null;
  }

  function bounds(weight, phase) {
    if (weight < 2100n * scale || weight > 3600n * scale) return null;
    // Fig. 2-1. Keep the forward moment as a fraction until comparison.
    const [start, arm, span, rise] = weight <= 2700n * scale
      ? [2100n, 1378n, 600n, 13n]
      : [2700n, 1391n, 900n, 41n];
    const width = span * scale;
    let min = weight * (arm * width + rise * (weight - start * scale));
    let max = weight * 1481n;
    if (phase === "takeoff" && weight >= 2200n * scale) {
      const low = momentLimit(weight, forwardSegments);
      const high = momentLimit(weight, aftSegments);
      if (low !== null && low * width > min) min = low * width;
      if (high !== null && high < max) max = high;
    }
    return { min, width, max };
  }

  // Display only. Five endpoints fall inside spans omitted from the checks
  // because Fig. 2-1 is tighter there. Recover the other entries from the
  // existing segments, at published weights only.
  function tableEntry(lb) {
    const w = BigInt(lb) * scale;
    const low = momentLimit(w, forwardSegments);
    const high = momentLimit(w, aftSegments);
    return {
      weight: lb,
      min: low === null ? {2750: 383, 2800: 390, 2850: 398}[lb] : Number(low) / 1e10,
      max: high === null ? {3450: 511, 3500: 519}[lb] : Number(high) / 1e10,
    };
  }

  function explain({ weight, phase }) {
    const w = BigInt(Math.round(weight * Number(scale)));
    function cgRange(limit) {
      return [
        Number(limit.min) / Number(limit.width * w * 10n),
        Number(limit.max) / Number(w * 10n),
      ];
    }
    const figure = bounds(w);
    if (!figure) return {};
    const detail = { figure: cgRange(figure) };
    if (phase !== "takeoff" || weight < 2200) return detail;
    const lower = tableEntry(Math.floor(weight / 50) * 50);
    const upper = tableEntry(Math.ceil(weight / 50) * 50);
    const fraction = number(w - BigInt(lower.weight) * scale) / 50;
    const interpolate = key => lower[key] + fraction * (upper[key] - lower[key]);
    const indices = [interpolate("min"), interpolate("max")];
    return {
      ...detail, lower, upper, fraction, indices,
      converted: indices.map(index => index * 1000 / weight),
      common: cgRange(bounds(w, phase)),
    };
  }

  function envelope(phase, currentWeight) {
    const front = [], aft = [];
    function add(lb, usePhase) {
      const w = BigInt(Math.round(lb * Number(scale)));
      const { min, width, max } = bounds(w, usePhase);
      const lo = Number(min) / Number(width * w * 10n);
      const hi = Number(max) / Number(w * 10n);
      // Between adjacent pounds the moment bounds are convex (min) and
      // concave (max). Where a straight CG chord would bow out, join the
      // endpoint tangents of the interpolated moment / weight instead.
      if (usePhase === "takeoff" && lb > 2200) {
        const [l, prev] = front.at(-1), h = aft.at(-1)[0];
        const mid = 2 * prev * lb / (prev + lb);
        const tangent = (a, b) => [(a * prev + b * lb) / (prev + lb), mid];
        if (lo > l) front.push(tangent(l, lo));
        if (hi < h) aft.push(tangent(h, hi));
      }
      front.push([lo, lb]);
      aft.push([hi, lb]);
    }
    add(2100);
    if (phase === "takeoff") {
      add(2200); // left limit, before the first table weight
      for (let lb = 2200; lb <= 3600; lb++) {
        // Include the exact marker weight even between integer samples.
        if (lb > 2200 && lb - 1 < currentWeight && currentWeight < lb)
          add(currentWeight, phase);
        add(lb, phase);
      }
    } else {
      add(2700);
      add(phase === "zero" ? 3400 : 3600);
    }
    return front.concat(aft.reverse());
  }

  function position(weight, moment10, phase) {
    const issues = [];
    if (phase === "zero" && weight > 3400n * scale)
      issues.push("燃料なし重量が 3,400 lb 超");
    const limit = bounds(weight, phase);
    if (!limit) {
      issues.push("図の重量範囲外");
    } else {
      if (moment10 * limit.width < limit.min) issues.push("前方限界を超過");
      if (moment10 > limit.max) issues.push("後方限界を超過");
    }
    return {
      phase,
      weight: number(weight),
      index: number(moment10) / 10000,
      cg: Number(moment10) / (10 * Number(weight)),
      issues,
    };
  }

  function decimal(data, key, label, positive = false) {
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

  function flightBurn(data) {
    const tenth = scale / 10n;
    let amount;
    if (data.burnMode === "nav" || (data.burnMode !== "time" && String(data.burn ?? "").trim())) {
      amount = decimal(data, "burn", "飛行消費量");
    } else {
      const hours = decimal(data, "hours", "飛行時間の時");
      const minutes = decimal(data, "minutes", "飛行時間の分");
      if (minutes >= 60n * scale || minutes % scale || hours % scale)
        throw Error("時間は整数、分は 0〜59 の整数で入力してください。");
      // 16.5 gal/h = 0.275 gal per whole minute, exact at this scale.
      amount = (hours * 60n + minutes) * 275n / 1000n;
    }
    // Round each leg up once, before checking fuel and computing W&B.
    return ((amount + tenth - 1n) / tenth) * tenth;
  }

  function calculate(data,{partial=false}={}) {
    const decimalValue = (...args) => decimal(data, ...args);
    const empty = decimalValue("empty", "基本空虚重量", true);
    const index = decimalValue("index", "基本空虚モーメント / 1,000", true);
    const seats = ["前席左", "前席右", "後席左", "後席右"].map((label, i) =>
      decimalValue("seat" + i, label, i === 0),
    );
    const count = seats.filter(Boolean).length;
    const bag =
      data.bagMode === "sheet"
        ? 49n * scale + BigInt(count) * 2500000n
        : decimalValue("bag", "荷物重量");
    const load = decimalValue("fuel", "搭載燃料");
    let taxi=null, burn=null, incomplete='';
    try{
      if (!["yes", "no"].includes(data.taxi))
        throw Error("始動・地上走行の有無を選んでください。");
      taxi=data.taxi==="yes"?9n*scale:0n;
      if(taxi>load*6n)throw Error("地上消費量が搭載燃料を超えています。");
      burn=flightBurn(data);
      if(taxi+burn*6n>load*6n)throw Error("地上と飛行の消費量が搭載燃料を超えています。");
    }catch(e){
      if(!partial)throw e;
      incomplete=e.message;
    }
    const front = seats[0] + seats[1],
      rear = seats[2] + seats[3];
    const baggage = ((bag + scale - 1n) / scale) * scale;
    const zero = empty + front + rear + baggage;
    // Moment in tenths of lb·in, scaled. H8 already holds the moment index.
    const base =
      index * 10000n + front * 1435n + rear * 1800n + baggage * 2080n;
    const fuel = load * 6n;
    const remaining = incomplete ? null : fuel - taxi - burn * 6n;
    const amounts = {
      ramp: fuel,
      takeoff: taxi===null||fuel<taxi?null:fuel - taxi,
      landing: remaining,
      zero: 0n,
    };
    const rows = Object.keys(phases).filter(k=>amounts[k]!==null).map((phase) => {
      const weight = zero + amounts[phase];
      const moment10 = base + amounts[phase] * 1549n;
      return position(weight, moment10, phase);
    });
    const warnings = [];
    if (baggage > 130n * scale) warnings.push("荷物が 130 lb 超");
    if (load > 92n * scale) warnings.push("搭載燃料が 92 US gal 超");
    return {
      rows,
      warnings,
      count,
      front: number(front),
      rear: number(rear),
      bag: number(baggage),
      burn: burn===null?undefined:number(burn),
      remaining: remaining===null?undefined:number(remaining / 6n),
      incomplete,
      taxi: taxi===null?undefined:number(taxi),
    };
  }
  return { calculate, envelope, explain, phases, fuelUsed:data=>number(flightBurn(data)) };
})();
if (typeof module !== "undefined") module.exports = Balance;
