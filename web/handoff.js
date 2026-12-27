"use strict";

// Provisional NavMate #756 v1. Decode and check the whole file before constructing INPUT values.
const Handoff = (() => {
  const fields = {
    runway: ["manual"],
    oatC: ["manual", "navlog", "ftd"],
    windFromDeg: ["manual", "taf", "ftd"],
    windKt: ["manual", "taf", "ftd"],
    qnhInHg: ["manual"],
  };
  function check(ok, message) {
    if (!ok) throw Error(message);
  }
  function exact(obj, keys) {
    check(obj && typeof obj === "object" && !Array.isArray(obj)
      && keys.every(k => Object.hasOwn(obj, k)), "必須項目が不足しています。");
    check(Object.keys(obj).length === keys.length, "未対応の項目が含まれています。");
  }
  const decimal = (n, places) => Number.isFinite(n) && Number(n.toFixed(places)) === n;
  const matches = (s, re) => typeof s === "string" && re.test(s);

  function station(a, label) {
    exact(a, ["icao", ...Object.keys(fields)]);
    check(matches(a.icao, /^[A-Z]{4}$/), label + "空港のコードが不正です。");
    for (const [key, sources] of Object.entries(fields)) {
      exact(a[key], ["value", "source"]);
      const { value, source } = a[key];
      const missing = source === "missing" || (key === "qnhInHg" && source === "inapplicable");
      check(value === null ? missing : sources.includes(source), label + "の値と出典が一致しません。");
      if (value === null) continue;
      if (key === "runway") {
        check(matches(value, /^(0[1-9]|[12]\d|3[0-6])[LCR]?$/), label + "の RWY が不正です。");
      } else {
        check(Number.isFinite(value), label + "の気象値は数値が必要です。");
        if (key === "windFromDeg") check(value >= 0 && value <= 360, label + "の風向が範囲外です。");
        if (key === "windKt") check(value >= 0, label + "の風速が範囲外です。");
        if (key === "qnhInHg") check(value >= 0.01 && value <= 99.99 && decimal(value, 2),
          label + "の QNH は inHg で小数2桁までです。");
      }
    }
  }

  function decode(bytes) {
    let p, text;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      p = JSON.parse(text);
    } catch {
      throw Error("UTF-8 の JSON を読み込めません。");
    }
    const keys = ["format", "version", "flightDate", "etdJst", "etaUtc", "eteSeconds",
      "fobUsGal", "navBofUsGal", "taxiRunupUsGal", "departure", "arrival"];
    exact(p, keys);
    check(p.format === "navmate.sr22-flight", "NavMate の飛行条件ファイルを選択してください。");
    check(p.version === 1, "未対応のバージョンです。");
    const { flightDate, etdJst, etaUtc, eteSeconds, fobUsGal, navBofUsGal, taxiRunupUsGal } = p;
    check(matches(flightDate, /^\d{4}-\d\d-\d\d$/) && !flightDate.startsWith("0000")
      && matches(etdJst, /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\+09:00$/)
      && flightDate === etdJst.slice(0, 10) && Number.isFinite(Date.parse(etdJst))
      && new Date(Date.parse(etdJst) + 9 * 3600000).toISOString().slice(0, 10) === flightDate,
      "飛行日と出発時刻（JST）を確認してください。");
    check(Number.isFinite(eteSeconds) && eteSeconds > 0, "ETE は正の秒数で指定してください。");
    // Truncate decimal seconds, avoiding e.g. 1.001 * 1000 === 1000.9999999999999.
    const [whole, fraction = ""] = String(eteSeconds).split(".");
    const millis = eteSeconds < 0.001 ? 0 : Number(whole) * 1000 + Number(fraction.padEnd(3, "0").slice(0, 3));
    const eta = new Date(Date.parse(etdJst) + millis);
    check(Number.isFinite(eta.getTime())
      && matches(etaUtc, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)
      && eta.toISOString() === etaUtc,
      "ETD・ETE（秒）と ETA（UTC）が一致しません。");
    check(decimal(fobUsGal, 6) && fobUsGal > 0 && fobUsGal <= 200, "FOB（US gal）の値が不正です。");
    check(decimal(navBofUsGal, 1) && navBofUsGal >= 0, "NAV B/O は 0.1 US gal 単位で指定してください。");
    check([0, 1.5].includes(taxiRunupUsGal), "Run up は 0 または 1.5 US gal です。");
    station(p.departure, "出発");
    station(p.arrival, "到着");
    // JSON.parse silently collapses duplicate keys. Count the original members too.
    const members = text.match(/"(?:[^"\\]|\\.)*"\s*:/g);
    check(members.length === keys.length + 2 * (1 + 3 * Object.keys(fields).length), "項目が重複しています。");
    return p;
  }

  // The existing performance inputs accept decimal text but not exponent notation.
  function temperature(n) {
    if (n === null) return "";
    const [mantissa, exponent] = String(Math.abs(n)).split("e");
    if (!exponent) return String(n);
    const digits = mantissa.replace(".", "");
    const point = 1 + Number(exponent);
    return (n < 0 ? "-" : "") + (point <= 0
      ? "0." + "0".repeat(-point) + digits : digits.padEnd(point, "0"));
  }

  // NavMate #756: the NAV LOG display value already excludes Run up and reserve.
  function inputs(p, performance) {
    const patch = {
      date: p.flightDate, fuel: String(p.fobUsGal), taxi: p.taxiRunupUsGal ? "yes" : "no",
      burnMode: "nav", burn: String(p.navBofUsGal), hours: "", minutes: "",
      intersection: "通常", oppIntersection: "通常", destTwy: "通常", destOppTwy: "通常",
    };
    for (const [key, a] of [["dep", p.departure], ["dest", p.arrival]]) {
      check(performance.airports.includes(a.icao), "未対応の空港です。第1レグを手入力してください。");
      patch[key] = a.icao;
      patch[key + "RWY"] = performance.directions(a.icao).includes(a.runway.value) ? a.runway.value : "";
      patch[key + "Temp"] = temperature(a.oatC.value);
      patch[key + "Qnh"] = a.qnhInHg.value === null ? "" : String(Math.round(a.qnhInHg.value * 100)).padStart(4, "0");
      patch[key + "Wind"] = "";
      patch[key + "Time"] = "";
    }
    return patch;
  }
  return { decode, inputs };
})();
if (typeof module !== "undefined") module.exports = Handoff;
