"use strict";
const $ = (s) => document.querySelector(s);
const form = $("form");
const selector = form.elements.aircraft;
for (const row of aircraft) {
  selector.add(new Option(row.code + "（Excel・未確認）", row.code));
}
let manual = null;
function syncAircraft() {
  const { empty, index } = form.elements;
  const row = aircraft.find((item) => item.code === selector.value);
  if (row) {
    manual ??= { empty: empty.value, index: index.value };
    empty.value = row.empty;
    index.value = row.index;
  } else if (manual) {
    empty.value = manual.empty;
    index.value = manual.index;
    manual = null;
  }
  empty.readOnly = index.readOnly = !!row;
  $("#source").hidden = !row;
}
const colors = ["#6248ae", "#006cb2", "#cd5217", "#007564"];
const sample = {
  empty: 2400,
  index: 336,
  seat0: 160,
  seat1: 140,
  seat2: 0,
  seat3: 0,
  bagMode: "manual",
  bag: 50,
  fuel: 60,
  taxi: "yes",
  burn: 22.99,
};
let selected = "takeoff";
let example = false;
let result;

const views = new Map([
  ["", "重心包絡線"],
  ["balance", "重量分布と重心"],
  ["takeoff", "離陸時の重量・重心"],
  ["landing", "着陸時の重量・重心"],
]);
let view = "";
function switchView(next, push = false) {
  view = views.has(next) ? next : "";
  if (push && location.protocol !== "file:") {
    history.pushState(
      null,
      "",
      location.pathname + (view ? "?view=" + view : ""),
    );
  }
  for (const tab of document.querySelectorAll("[data-view]")) {
    tab.setAttribute("aria-pressed", String(tab.dataset.view === view));
  }
  $(".layout").classList.toggle("viewing", !!view);
  $("#heading").textContent = views.get(view);
  selected = view === "landing" ? "landing" : "takeoff";
  display();
}
function readView() {
  switchView(new URLSearchParams(location.search).get("view"));
}
function showDetail(rows) {
  $("#detail").hidden = !view;
  if (!view) return;
  const row = rows.find((item) => item.phase === view);
  let metrics, note;
  if (view === "balance") {
    metrics = [
      ["前席 lb", result?.front],
      ["後席 lb", result?.rear],
      ["荷物 lb", result?.bag],
    ];
    note = "前席・後席は左右の合計です。荷物は計算に使う整数値です。";
  } else {
    metrics = [
      ["重量 lb", row?.weight],
      ["指数", row?.index, 3],
      ["CG in", row?.cg, 2],
    ];
    const name = Balance.phases[view];
    const change =
      view === "takeoff"
        ? "ランプから地上消費分を控除"
        : "離陸から飛行消費分を控除";
    note = change + "します。" + name + "距離・逆滑走路の性能は未計算です。";
  }
  $("#detail dl").innerHTML = metrics
    .map(
      ([label, value, digits = 1]) =>
        `<div><dt>${label}</dt><dd>${value == null ? "—" : format(value, digits)}</dd></div>`,
    )
    .join("");
  $("#phaseNote").textContent = note;
}
function draw(rows) {
  const svg = $("#chart");
  const width = Math.max(295, Math.round(svg.getBoundingClientRect().width));
  const height = width < 450 ? 300 : 350;
  const x = (cg) => 49 + ((cg - 136) / 14) * (width - 66);
  const y = (lb) => 30 + ((3700 - lb) / 1700) * (height - 78);
  svg.setAttribute("viewBox", "0 0 " + width + " " + height);
  const text = (a, b, t, anchor = "middle") =>
    `<text x="${a}" y="${b}" text-anchor="${anchor}" fill="#4c6378" font-size="12">${t}</text>`;
  let html =
    text(4, 15, "重量 lb", "start") +
    text(width / 2, height - 3, "重心位置 CG (in)");
  for (let cg = 136; cg <= 150; cg += 2) {
    html +=
      `<path d="M${x(cg)} 30V${y(2000)}" stroke="#dbe5ed"/>` +
      text(x(cg), height - 29, cg);
  }
  for (let lb = 2000; lb <= 3600; lb += 200) {
    html +=
      `<path d="M49 ${y(lb)}H${x(150)}" stroke="#dbe5ed"/>` +
      text(40, y(lb) + 4, lb, "end");
  }
  const points = Balance.limits
    .map(([a, b]) => [x(a), y(b)].join(","))
    .join(" ");
  html += `<polygon points="${points}" fill="#64d7ca" fill-opacity=".19" stroke="#007773" stroke-width="2"/>
    <path d="M${x(139.1 + (4.1 * 7) / 9)} ${y(3400)}H${x(148.1)}" stroke="#9b6410" stroke-width="2" stroke-dasharray="5 4"/>`;
  let highlight = "";
  rows.forEach(({ phase, cg, weight }, i) => {
    if (offChart({ cg, weight })) return;
    const point = `<circle cx="${x(cg)}" cy="${y(weight)}" r="5" fill="${colors[i]}" stroke="white" stroke-width="1.5"/>`;
    if (selected === phase) {
      highlight =
        `<circle cx="${x(cg)}" cy="${y(weight)}" r="9" stroke="${colors[i]}" fill="none" stroke-width="2"/>` +
        point;
    } else html += point;
  });
  svg.innerHTML = html + highlight;
}
function offChart({ cg, weight }) {
  return cg < 136 || cg > 150 || weight < 2000 || weight > 3700;
}
function format(value, digits) {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}
function display() {
  const rows = result?.rows ?? [];
  showDetail(rows);
  draw(rows);
  $("tbody").innerHTML = Object.entries(Balance.phases)
    .map(([key, name], i) => {
      const row = rows[i];
      const active = !!row && selected === key;
      const values = row
        ? [format(row.weight, 1), format(row.index, 3), format(row.cg, 2)]
        : ["—", "—", "—"];
      return `<tr class="${active ? "selected" : ""}"><td><button type="button" data-phase="${key}" aria-pressed="${active}" ${row ? "" : "disabled"}>
      <svg width="11" height="11" aria-hidden="true"><circle cx="5" cy="5" r="5" fill="${colors[i]}"/></svg> ${name}</button></td>${values.map((v) => "<td>" + v + "</td>").join("")}</tr>`;
    })
    .join("");
}
function update() {
  syncAircraft();
  const data = Object.fromEntries(new FormData(form));
  const auto = data.bagMode === "sheet";
  const fields = form.elements;
  fields.bag.disabled = auto;
  $("#manualBag").hidden = auto;
  $("#autoBag").hidden = !auto;
  $("#bagWeight").value = "—";
  fields.hours.disabled = fields.minutes.disabled = !!fields.burn.value.trim();
  $("#bagNote").textContent = auto
    ? "49 lb ＋ 搭乗者数 × 2.5 lb を整数に切り捨てます。"
    : "整数 lb に切り捨てて加算します。";
  const msg = $("#message");
  result = null;
  $("#summary").textContent = "";
  try {
    result = Balance.calculate(data);
    $("#bagWeight").value = result.bag;
    const issues = [...result.warnings];
    for (const row of result.rows) {
      const notes = [...row.issues];
      if (offChart(row)) notes.push("描画範囲外のため点を非表示");
      if (notes.length)
        issues.push(Balance.phases[row.phase] + "：" + notes.join("、"));
    }
    msg.className = issues.length ? "error" : "";
    msg.textContent = issues.length
      ? issues.join("。")
      : "状態名を選ぶと、その点を強調します。適合判定は行いません。";
    $("#summary").textContent =
      `搭乗 ${result.count} 人 · 荷物 ${result.bag} lb · 地上消費 ${result.taxi} lb · 飛行消費 ${format(result.burn, 1)} US gal · 着陸時残量 ${format(result.remaining, 2)} US gal`;
  } catch (error) {
    msg.className = fields.empty.value ? "error" : "";
    msg.textContent = error.message;
  }
  $("#mode").textContent = example
    ? "架空例・編集を含む"
    : result
      ? "参考値"
      : "入力待ち";
  if (selector.value)
    $("#mode").textContent =
      selector.value + (example ? "・架空例を含む" : "・未確認");
  display();
}
function showResults() {
  $("#result").focus({ preventScroll: true });
  $("#result").scrollIntoView({ block: "start" });
}
function replace(useExample) {
  if (
    (form.elements.taxi.value ||
      form.elements.bagMode.value === "sheet" ||
      Array.from(form.querySelectorAll("input")).some(
        (input) => input.value,
      )) &&
    !confirm(
      useExample
        ? "現在の入力を架空例に置き換えますか？"
        : "入力内容をすべて消去しますか？",
    )
  )
    return;
  manual = null;
  form.reset();
  example = useExample;
  if (example)
    for (const [key, v] of Object.entries(sample)) form.elements[key].value = v;
  update();
  if (example) showResults();
  else {
    if (view) switchView("", true);
    form.elements.empty.focus();
  }
}
form.addEventListener("input", update);
form.addEventListener("submit", (e) => {
  e.preventDefault();
  update();
  showResults();
});
$("#clear").onclick = () => replace(false);
$("#sample").onclick = () => replace(true);
$("tbody").onclick = (e) => {
  const button = e.target.closest("button");
  if (!button || !result) return;
  selected = button.dataset.phase;
  display();
  $('button[data-phase="' + selected + '"]').focus({ preventScroll: true });
};
$("nav").onclick = (event) => {
  const tab = event.target.closest("[data-view]");
  if (tab && tab.dataset.view !== view) switchView(tab.dataset.view, true);
};
$("#edit").onclick = () => {
  switchView("", true);
  selector.focus();
};
window.addEventListener("popstate", readView);
readView();
window.addEventListener("resize", () => draw(result?.rows ?? []));
update();
