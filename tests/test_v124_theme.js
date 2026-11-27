// v124 — بند ۵۱ (حالت تیرهٔ طراح فرم lyDlg؛ کاغذ lyDoc روشن) و بند ۵۲ (رنگ نمودارهای داشبورد و وام مهر با توکن‌های CSS).
// بررسی ایستا (بدون مرورگر): HTML، theme.css و منبع JS. بررسی دیداری در Chromium با css_harness.py جداگانه انجام می‌شود.
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const CLIENT = path.join(__dirname, "..", "client");
const read = (rel) => fs.readFileSync(path.join(CLIENT, rel), "utf8");
const HTML = read("payslip-online.html");
const CSS = read("css/theme.css");
const stripCss = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const CSS_NC = stripCss(CSS);
const DASH = read("js/dashboard/dashboard.js");
const MEHR = read("js/loans/mehr.js");
const appCss = HTML.slice(HTML.indexOf('<style id="appCss">'), HTML.indexOf("</style>", HTML.indexOf('<style id="appCss">')));

// بلوک {…} که با selector شروع می‌شود (با شمارش آکولاد)
const block = (src, selector, from = 0) => {
  const i = src.indexOf(selector, from);
  assert.ok(i >= 0, "selector پیدا نشد: " + selector);
  let d = 0, j = src.indexOf("{", i);
  const start = j;
  for (; j < src.length; j++) { if (src[j] === "{") d++; else if (src[j] === "}" && --d === 0) break; }
  return src.slice(start + 1, j);
};
const rootBlock = block(CSS_NC, ":root{");
const darkBlock = block(CSS_NC, "html.ui-dark{");

const TOK_THEMED = ["1", "2", "3", "4", "soft", "axis", "label", "value", "zero", "grid"];       // در حالت تیره بازتعریف می‌شوند
const TOK_FIXED = ["pending", "paid", "failed", "cancelled", "use", "charge", "heir"];            // مثل حالت روشن می‌مانند (ظاهر فعلی)
const TOK_ALIAS = ["ink", "accent", "active", "retired", "ended"];                                 // ارجاع به توکن‌های پایه
const tokDef = (blk, n) => new RegExp(`--ui-chart-${n}:([^;]+);`).exec(blk);

// ---------------- بند ۵۱ ----------------
exports["v124/۵۱: lyDlg، نوار ابزار و بوم بدون style درون‌خطی‌اند و lyDoc سفید می‌ماند"] = () => {
  assert.ok(/<div id="lyDlg" class="ly-dlg" hidden>/.test(HTML));
  assert.ok(/<div class="ly-bar"><b id="lyTitle">/.test(HTML));
  assert.ok(/<div id="lyCanvas" class="ly-canvas"><div id="lyDoc"><\/div>/.test(HTML));
  const seg = HTML.slice(HTML.indexOf('<div id="lyDlg"'), HTML.indexOf('<div class="modalWrap" id="pwDlg"'));
  assert.ok(!/style="[^"]*(background|color)\s*:/.test(seg.replace(/<input type="range"[^>]*>/, "")), "رنگ درون‌خطی در پنجرهٔ چیدمان");
  // قاعده‌های ایستا (حالت روشن مثل قبل)
  assert.ok(/\.ly-dlg\{position:fixed;inset:0;z-index:900;background:#e2e8f0;flex-direction:column\}/.test(appCss));
  assert.ok(/\.ly-bar\{[^}]*background:var\(--card\);border-bottom:1px solid var\(--line\);display:flex;gap:8px;flex-wrap:wrap;align-items:center\}/.test(appCss));
  assert.ok(/\.ly-canvas\{flex:1;overflow:auto;padding:16px;position:relative\}/.test(appCss));
  assert.ok(/#lyDoc\{margin:0 auto;background:#fff;box-shadow:0 2px 12px rgba\(0,0,0,\.18\);padding:6mm\}/.test(appCss));
};

exports["v124/۵۱: حالت تیره — پنجره و ابزارها با توکن‌اند، کاغذ lyDoc روشن؛ رنگ ثابت قدیمی حذف شد"] = () => {
  assert.ok(/html\.ui-dark \.ly-dlg\{background:var\(--bg\)\}/.test(CSS_NC));
  assert.ok(/html\.ui-dark #lyTools\{background:color-mix\(in srgb,var\(--amber-soft\) 45%,var\(--card\)\)/.test(CSS_NC));
  assert.ok(/html\.ui-dark #lyTools \.lyh\{color:var\(--amber-ink\)/.test(CSS_NC), "عنوان بخش‌های ابزار در تیره خوانا نیست");
  assert.ok(!CSS_NC.includes("#1d1a10"), "رنگ ثابت قدیمی #1d1a10 باقی مانده");
  // lyDoc کنار کاغذهای دیگر روشن می‌ماند و هیچ قاعدهٔ تیره‌ای زمینهٔ آن را عوض نمی‌کند
  assert.ok(/html\.ui-dark :is\(\.sheet,\.doc,\.cq-paper,#lyDoc\)\{background:#fff;color:#000;color-scheme:light;/.test(CSS_NC));
  for (const m of CSS_NC.matchAll(/html\.ui-dark[^{}]*#lyDoc(?![^{}]*\*)[^{}]*\{([^}]*)\}/g)) {
    assert.ok(!/background:(?!#fff)/.test(m[1]), "زمینهٔ lyDoc در تیره نباید عوض شود: " + m[0].slice(0, 80));
  }
  // lyDoc دیگر style درون‌خطی ندارد تا قاعدهٔ عمومی [style*="background:#fff"] تیره‌اش نکند
  assert.ok(!/id="lyDoc"[^>]*style=/.test(HTML));
};

// ---------------- بند ۵۲ ----------------
exports["v124/۵۲: JS نمودارها رنگ ثابت (hex) در fill/stroke/stop-color/background ندارد"] = () => {
  for (const [name, src] of [["dashboard.js", DASH], ["mehr.js", MEHR]]) {
    const bad = [...src.matchAll(/(?:fill|stroke|stop-color)=\\?"#[0-9a-fA-F]{3,8}|<i style="[^"]*background:#[0-9a-fA-F]{3,8}|\bMH_COL\b/g)].map((m) => m[0]);
    assert.deepStrictEqual(bad, [], name + ": رنگ ثابت نمودار: " + bad.join(" | "));
  }
};

exports["v124/۵۲: انتخابگرهای قدیمی [fill/stroke/stop-color] و رنگ‌دهی داشبورد-محور حذف شده‌اند"] = () => {
  assert.ok(!/\[(fill|stroke|stop-color)=/.test(CSS_NC));
  assert.ok(!/legend i\[style\*=/.test(CSS_NC));
  assert.ok(!/#page-dashboard\{[^}]*--ui-chart-/.test(CSS_NC), "توکن نمودار نباید داشبورد-محور باشد");
  assert.ok(!/html\.ui-dark #page-dashboard\{[^}]*--ui-chart-/.test(CSS_NC));
  assert.ok(!/html\.ui-dark #page-dashboard \.chart-box text/.test(CSS_NC));
  // خط‌چین شبکهٔ داشبورد (قاعدهٔ عنصری) باقی است
  assert.ok(/#page-dashboard \.chart-box line\{stroke:var\(--line\);stroke-dasharray:3 4\}/.test(CSS_NC));
};

exports["v124/۵۲: توکن‌ها در دامنهٔ مشترک :root و html.ui-dark تعریف شده‌اند و مقدار روشن همان قبلی است"] = () => {
  const lightExpect = { 1: "#1c315b", 2: "#2c9893", 3: "#4476a0", 4: "#88cdc8", soft: "#cbd9ec", axis: "#94a3b8", label: "#64748b", value: "#475569", zero: "#cbd5e1", grid: "#eef2f7",
    heir: "#8b5cf6", pending: "#f59e0b", paid: "#10b981", failed: "#ef4444", cancelled: "#94a3b8", use: "#2563eb", charge: "#8b5cf6" };
  for (const [n, v] of Object.entries(lightExpect)) assert.strictEqual(tokDef(rootBlock, n) && tokDef(rootBlock, n)[1], v, "--ui-chart-" + n);
  for (const n of TOK_ALIAS) assert.ok(tokDef(rootBlock, n), "توکن ارجاعی " + n);
  assert.strictEqual(tokDef(rootBlock, "active")[1], "var(--emerald)");
  assert.strictEqual(tokDef(rootBlock, "retired")[1], "var(--amber)");
  assert.strictEqual(tokDef(rootBlock, "ended")[1], "var(--red)");
  // حالت تیره: رنگ‌های سری و متن/شبکه بازتعریف می‌شوند؛ وضعیت‌ها/شارژ وام مهر نه (ظاهر فعلی)
  const darkExpect = { 1: "var(--ui-blue-hi)", 2: "#3cc0b8", 3: "#3f6fae", 4: "#9fe0da", soft: "#2b3b57", axis: "var(--muted)", label: "var(--muted)", value: "var(--muted)", zero: "var(--line)", grid: "var(--line)" };
  for (const [n, v] of Object.entries(darkExpect)) assert.strictEqual(tokDef(darkBlock, n) && tokDef(darkBlock, n)[1], v, "dark --ui-chart-" + n);
  for (const n of TOK_FIXED) assert.ok(!tokDef(darkBlock, n), "توکن " + n + " نباید در تیره عوض شود");
  assert.deepStrictEqual(TOK_THEMED.concat(TOK_FIXED, TOK_ALIAS).filter((n, i, a) => a.indexOf(n) !== i), []);
};

exports["v124/۵۲: هر کلاس رنگ استفاده‌شده در JS قاعدهٔ CSS و توکن دارد (شامل کلاس‌های پویا)"] = () => {
  const used = new Set();
  for (const src of [DASH, MEHR]) for (const m of src.matchAll(/\b(cf|cs|cb|cst|cbr)-([a-z0-9]+)\b/g)) used.add(m[1] + "-" + m[2]);
  // کلاس‌های پویا: cf-${k} (pending/paid/failed)، cbr-${k} (+cancelled)، cs-/cb-${p.tone}
  for (const k of ["pending", "paid", "failed"]) used.add("cf-" + k);
  for (const k of ["pending", "paid", "failed", "cancelled"]) used.add("cbr-" + k);
  for (const t of ["active", "retired", "heir", "ended"]) { used.add("cs-" + t); used.add("cb-" + t); }
  const prop = { cf: "fill", cs: "stroke", cb: "background", cst: "stop-color", cbr: "border-right" };
  assert.ok(used.size >= 30, "شمارش کلاس‌ها: " + used.size);
  for (const cl of used) {
    const [p, name] = [cl.slice(0, cl.indexOf("-")), cl.slice(cl.indexOf("-") + 1)];
    const rule = new RegExp(`\\.${cl}\\{[^}]*${prop[p]}[^}]*var\\(--ui-chart-${name}\\)`).test(CSS_NC)
      || (p === "cbr" && new RegExp(`\\.${cl}\\{border-right:4px solid var\\(--ui-chart-${name}\\)\\}`).test(CSS_NC));
    assert.ok(rule, "قاعدهٔ CSS برای ." + cl);
    assert.ok(tokDef(rootBlock, name), "توکن --ui-chart-" + name + " برای ." + cl);
  }
  // «علل عدم دریافت» باید از گرادیان پایهٔ .hb-bar i قوی‌تر باشد؛ کارت‌های خلاصهٔ وام مهر از قاعدهٔ #page-mehr .wk-sum div
  assert.ok(/\.hb-bar i\.cb-failed\{background:var\(--ui-chart-failed\)\}/.test(CSS_NC));
  assert.ok(/#page-mehr \.wk-sum \.cbr-pending\{border-right:4px solid/.test(CSS_NC));
  assert.ok(/<div class="cbr-\$\{k\}">/.test(MEHR) && /<i class="cb-failed" style="width:/.test(MEHR));
};

exports["v124/۵۲: ساختار نمودارها (داده، نقشهٔ رنگ سری‌ها و وضعیت‌ها) دست‌نخورده است"] = () => {
  assert.ok(DASH.includes('[[d.net,"cf-1",-bw/2-1],[d.deductions,"cf-2",bw/2+1]]'));
  assert.ok(DASH.includes('class="${d.count?"cf-1":"cf-zero"}"') && DASH.includes('class="${i===0?"cf-accent":"cf-label"}"'));
  assert.ok(DASH.includes('class="cst-3"') && DASH.includes('class="cst-1"') && DASH.includes('class="cst-4"') && DASH.includes('class="cst-2"'));
  assert.ok(DASH.includes('tone:"active"') && DASH.includes('tone:"retired"') && DASH.includes('tone:"heir"') && DASH.includes('tone:"ended"'));
  assert.ok(MEHR.includes('class="cf-${k}"') && MEHR.includes('class="cs-charge"') && MEHR.includes('class="cf-use" opacity=".88"'));
  // legend/axis: همان ساختار؛ فقط رنگ از style/attribute به class رفته است
  assert.strictEqual((MEHR.match(/class="cs-grid"/g) || []).length, 2);
  assert.strictEqual((DASH.match(/class="cs-grid"/g) || []).length, 2);
};
