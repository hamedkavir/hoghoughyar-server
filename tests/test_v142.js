// v142: میانبرهای F4/F5 فقط در فرم‌هایی که واقعاً ذخیره (و ذخیره‌وچاپ) دارند؛ جمع کالا گرد نمی‌شود (فقط قسط).
//   کلاینت: کد واقعی ui/shortcuts.js و core/person-picker.js در یک VM اجرا می‌شود و رویداد keydown به همان شنوندهٔ ثبت‌شدهٔ
//   document داده می‌شود (نه فراخوانی مستقیم Action). Actionها جاسوس هستند تا فقط «فراخوانی شد/نشد» سنجیده شود.
//   مرورگر واقعی اجرا نمی‌شود (جزئیات در CHANGELOG).
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");
const H = require("./helpers");

const ROOT = path.join(__dirname, "..");
const JS = path.join(ROOT, "client", "js");
const read = (rel) => fs.readFileSync(path.join(JS, rel), "utf8");
const HTML = fs.readFileSync(path.join(ROOT, "client", "payslip-online.html"), "utf8");

// ---------------------------------------------------------------- راه‌اندازی
const WK_PAGES = eval(read("core/workspace.js").match(/const WK_PAGES=(\[[^\]]*\])/)[1]);
const KEYS = eval(read("core/person-picker.js").match(/K=(\["form"[^\]]*\])/)[1]);      // نگاشت جایگاه دکمهٔ تب → کلید تب
const OTHER_PAGES = ["dashboard", "personnel", "slips", "loans", "inventory", "reports", "closing", "settings", "institutions", "banks", "dcodes", "statushistory", "deceased", "schools", "users", "import"];

// آنچه باید رخ دهد؛ مستقل از پیاده‌سازی نوشته شده است. هر ترکیب دیگر (صفحه، تب) ← هیچ Action و هیچ preventDefault.
const EXPECT = {
  loanform: { loan: { save: "notice", saveprint: "receipt" }, cap: { save: "cap-save", saveprint: "cap-print" } },
  goods: { form: { save: "gd-save", saveprint: "gd-saveprint" } },
  advance: { form: { save: "adv-save", saveprint: "adv-saveprint" } },
  services: { form: { save: "sv-save", saveprint: "sv-saveprint" } },
  emdad: { form: { save: "em-save", saveprint: "em-saveprint" } },
  mehr: { form: { save: "mh-save", saveprint: "mh-saveprint" } },
  cheque: { form: { save: "cq-save", saveprint: "cq-saveprint" } },
  changes: { form: { save: "ch-save", saveprint: null } },
};
const ACTION_FN = { loanform: "loanAction", goods: "goodsAction", advance: "advAction", services: "svAction", emdad: "emAction", mehr: "mhAction", cheque: "cqAction", changes: "chAction" };

function boot() {
  const listeners = [], calls = [];
  const noop = () => {};
  const classList = { add: noop, remove: noop, toggle: noop, contains: () => false };
  const ctx = vm.createContext({});
  ctx.window = ctx;
  ctx.document = {
    querySelector: (sel) => (sel === "#apiBase" ? { value: "" } : null), querySelectorAll: () => [], body: { classList },
    addEventListener: (t, f, c) => listeners.push({ t, f, c: !!c }),
  };
  ctx.localStorage = { getItem: () => null, setItem: noop };
  ctx.MutationObserver = class { observe() {} };
  ctx.requestAnimationFrame = () => 1;
  ctx.scrollTo = noop;
  for (const f of ["core/boot.js", "core/state.js", "core/util.js"]) vm.runInContext(read(f), ctx, { filename: f });
  vm.runInContext("app.wk={cart:[],person:null,code:\"\"}", ctx);
  Object.assign(ctx, { enc: encodeURIComponent, showAlert: noop, can: () => true, PAGE_PERM: {}, WKL_PAGES: [], wklObs: {}, WK_PAGES });
  vm.runInContext(read("core/person-picker.js"), ctx, { filename: "core/person-picker.js" });
  // Actionها: جاسوس (نام تابع + act)
  for (const [page, fn] of Object.entries(ACTION_FN)) ctx[fn] = (a) => { calls.push({ page: vm.runInContext("app.page", ctx), fn, act: typeof a === "string" ? a : a.dataset.act }); };
  // تکیه‌گاه‌های بوت انتهای shortcuts.js و showPage (کد خود فایل واقعی است)
  for (const f of ["applySettingsPerms", "loadBackups", "renderDesigner", "renderPageEditor", "render", "showLogin", "refreshDashboard", "renderInventory"]) ctx[f] = noop;
  ctx.renderWk = (pg) => { calls.push({ page: pg, fn: "renderWk" }); };
  ctx.openWk = noop;
  vm.runInContext(read("ui/shortcuts.js"), ctx, { filename: "ui/shortcuts.js" });
  const set = (page, tab, person) => {
    vm.runInContext(`app.page=${JSON.stringify(page)};app.connected=true;app.user={name:"u"};app.wk.person=${JSON.stringify(person)};` +
      (page === "loanform" ? `app.wk.loanTab=${JSON.stringify(tab)};` : `setWkTab(${JSON.stringify(page)},${JSON.stringify(tab)});`), ctx);
  };
  // ارسال رویداد به همهٔ شنوندگان ثبت‌شدهٔ document (ترتیب ثبت؛ مثل dispatchEvent در فاز capture ← bubble)
  const fire = (type, init) => {
    const e = Object.assign({ type, key: "", code: "", ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, target: { closest: () => null },
      defaultPrevented: false, stopped: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, stopImmediatePropagation() { this.stopped = true; } }, init);
    for (const l of listeners.filter((x) => x.t === type && x.c).concat(listeners.filter((x) => x.t === type && !x.c))) { l.f(e); if (e.stopped) break; }
    return e;
  };
  const press = (k) => fire("keydown", { key: k, code: k });
  return { ctx, calls, listeners, set, fire, press, ev: (s) => vm.runInContext(s, ctx) };
}
const PERSON = { code: "1001", firstName: "الف", lastName: "ب", status: "شاغل" };
const only = (calls) => calls.filter((c) => c.fn !== "renderWk");

// ---------------------------------------------------------------- آزمون‌ها
exports["v142/شنوندهٔ مرکزی: keydown فقط یک بار و در فاز capture روی document ثبت می‌شود (در ماژول‌ها شنوندهٔ F4/F5 نیست)"] = () => {
  const t = boot();
  const kd = t.listeners.filter((l) => l.t === "keydown");
  assert.strictEqual(kd.length, 1, "تنها شنوندهٔ keydown: میانبر مرکزی");
  assert.strictEqual(kd[0].c, true);
  // هیچ ماژول دیگری F4/F5 را به‌صورت کلید (رشتهٔ کلید) نمی‌شناسد
  const bad = [];
  (function walk(d) {
    for (const n of fs.readdirSync(d)) {
      const f = path.join(d, n);
      if (fs.statSync(f).isDirectory()) { walk(f); continue; }
      if (!/\.js$/.test(n) || f === path.join(JS, "ui", "shortcuts.js")) continue;
      if (/["']F[45]["']/.test(fs.readFileSync(f, "utf8"))) bad.push(path.relative(JS, f));
    }
  })(JS);
  assert.deepStrictEqual(bad, [], "نباید F4/F5 در فایل دیگری مدیریت شود: " + bad);
};

exports["v142/ماتریس کامل: برای هر صفحه × هر تب × F4/F5 (با فردِ مانده از تب قبل) فقط ترکیب‌های مجاز Action اجرا می‌کنند"] = () => {
  const t = boot();
  const PT = t.ev("PAGE_TABS");
  let active = 0, inactive = 0;
  const pages = [...new Set(WK_PAGES.concat(OTHER_PAGES))];
  for (const pg of pages) {
    const tabs = pg === "loanform" ? ["loan", "cap"] : PT[pg] ? PT[pg].map((_, i) => KEYS[i]) : ["form"];
    for (const tab of tabs) for (const [kind, key] of [["save", "F4"], ["saveprint", "F5"]]) {
      t.calls.length = 0; t.set(pg, tab, PERSON);
      const e = t.press(key);
      const want = EXPECT[pg] && EXPECT[pg][tab] && EXPECT[pg][tab][kind];
      const label = `${pg}/${tab}/${key}`;
      if (want) {
        assert.deepStrictEqual(t.calls, [{ page: pg, fn: ACTION_FN[pg], act: want }], label);
        assert.strictEqual(e.defaultPrevented, true, label + " باید رویداد را بگیرد");
        active++;
      } else {
        assert.deepStrictEqual(t.calls, [], label + " نباید هیچ Actionای اجرا کند");
        assert.strictEqual(e.defaultPrevented, false, label + " نباید رویداد را متوقف کند (F5 = بازخوانی مرورگر)");
        inactive++;
      }
    }
  }
  // همهٔ ردیف‌های جدول انتظار واقعاً پوشش داده شده‌اند (۱۵ ترکیب فعال: ۲×۲ ثبت وام + ۶ صفحه × ۲ + تغییرات ماهانه × ۱)
  assert.strictEqual(active, 4 + 12 + 1);
  assert.ok(inactive > 40, "تعداد ترکیب‌های غیرفعال: " + inactive);
};

exports["v142/تب‌های گزارش/فهرست/نمایش: صراحتاً برای هر صفحهٔ دارای تب (فروش کالا، خدمات، مساعده، امداد، مهر، چک، تغییرات)"] = () => {
  const t = boot();
  const REPORT_TABS = { goods: ["rep", "rec"], services: ["rep"], advance: ["rep"], emdad: ["rep"], mehr: ["rep", "rec", "stat", "chg"], cheque: ["rep"], changes: ["rep"], insurance: ["rep", "rec"] };
  const PT = t.ev("PAGE_TABS");
  for (const [pg, tabs] of Object.entries(REPORT_TABS)) {
    assert.ok(PT[pg], pg + " باید در PAGE_TABS باشد");
    assert.strictEqual(PT[pg].length, tabs.length + 1, pg + ": تعداد تب‌ها (فرم + گزارش‌ها)");
    for (const tab of tabs) for (const key of ["F4", "F5"]) {
      t.calls.length = 0; t.set(pg, tab, PERSON);
      const e = t.press(key);
      assert.deepStrictEqual(t.calls, [], `${pg}/${tab}/${key}`);
      assert.strictEqual(e.defaultPrevented, false, `${pg}/${tab}/${key}`);
    }
  }
};

exports["v142/مسیر واقعی تغییر تب: کلیک روی دکمهٔ تب (person-picker) ← F4/F5 بی‌اثر؛ برگشت به تب فرد ← دوباره فعال (رفتار فعلی فرم حفظ)"] = () => {
  const t = boot();
  t.set("goods", "form", PERSON);
  t.calls.length = 0; t.press("F4");
  assert.deepStrictEqual(only(t.calls).map((c) => c.act), ["gd-save"]);
  const click = (v) => t.fire("click", { target: { closest: (s) => (s === "[data-wktab]" ? { dataset: { wktab: v } } : null) } });
  for (const v of ["goods:rep", "goods:rec"]) {
    click(v);                                    // person همچنان در app.wk مانده است
    assert.ok(t.ev("!!app.wk.person"), "فرد قبلی باقی می‌ماند (همان شرط باگ)");
    t.calls.length = 0;
    const e4 = t.press("F4"), e5 = t.press("F5");
    assert.deepStrictEqual(only(t.calls), [], v);
    assert.strictEqual(e4.defaultPrevented || e5.defaultPrevented, false, v);
  }
  click("goods:form");
  t.calls.length = 0; t.press("F5");
  assert.deepStrictEqual(only(t.calls).map((c) => c.act), ["gd-saveprint"]);
};

exports["v142/ثبت وام: هر دو حالت داخلی (وام / عملیات سرمایه) فعال می‌مانند و loanTab ناشناخته همان «وام» است"] = () => {
  const t = boot();
  for (const [tab, a4, a5] of [["loan", "notice", "receipt"], ["cap", "cap-save", "cap-print"], [undefined, "notice", "receipt"], ["", "notice", "receipt"]]) {
    t.set("loanform", "loan", PERSON); t.ev(`app.wk.loanTab=${JSON.stringify(tab)}`);
    t.calls.length = 0; t.press("F4"); t.press("F5");
    assert.deepStrictEqual(t.calls.map((c) => c.act), [a4, a5], String(tab));
  }
};

exports["v142/فرم بدون فرد انتخاب‌شده: چیزی ثبت نمی‌شود ولی رفتار فعلی (گرفتن رویداد) حفظ است؛ صفحهٔ دیگر و تغییرات F5 دست‌نخورده"] = () => {
  const t = boot();
  t.set("advance", "form", null);
  let e = t.press("F4");
  assert.deepStrictEqual(t.calls, []); assert.strictEqual(e.defaultPrevented, true);
  t.set("changes", "form", PERSON);
  e = t.press("F5");                               // تغییرات ماهانه ذخیره‌وچاپ ندارد
  assert.deepStrictEqual(t.calls, []); assert.strictEqual(e.defaultPrevented, false);
  t.set("vefagh", "form", PERSON);                 // صفحهٔ ثبتِ بدون F4/F5
  e = t.press("F4");
  assert.deepStrictEqual(t.calls, []); assert.strictEqual(e.defaultPrevented, false);
};

exports["v142/پیش‌شرط‌های شنونده: خارج از ورود، با پنجرهٔ باز، و صفحهٔ ناشناخته (مثل constructor) هیچ Actionای اجرا نمی‌شود"] = () => {
  const t = boot();
  t.set("goods", "form", PERSON);
  t.ev("app.connected=false"); t.press("F4"); assert.deepStrictEqual(t.calls, []);
  t.ev("app.connected=true"); t.ctx.document.querySelector = (s) => (/modalWrap/.test(s) ? {} : s === "#apiBase" ? { value: "" } : null);
  t.press("F4"); assert.deepStrictEqual(t.calls, []);
  t.ctx.document.querySelector = (s) => (s === "#apiBase" ? { value: "" } : null);
  for (const bad of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
    t.set(bad, "form", PERSON); const e = t.press("F4");
    assert.deepStrictEqual(t.calls, [], bad); assert.strictEqual(e.defaultPrevented, false, bad);
  }
};

exports["v142/جدول مرکزی با صفحه‌هایی که برچسب F4 دارند یکی است (صفحهٔ تازه با دکمهٔ F4 بدون ردیف در SC_FORMS نمی‌ماند)"] = () => {
  const FILES = { loanform: "loans/loans.js", goods: "inventory/goods.js", advance: "loans/advances.js", services: "modules/services.js", emdad: "loans/emdad.js", mehr: "loans/mehr.js", cheque: "modules/cheques-banks.js", changes: "modules/monthly-changes.js" };
  const labeled = Object.keys(FILES).filter((p) => /class="kbd">F4</.test(read(FILES[p])));
  assert.deepStrictEqual(labeled.sort(), Object.keys(EXPECT).sort());
  // هیچ ماژول دیگری برچسب F4/F5 ندارد (وفاق، بیمه، زندگی، گزارش‌ها، …)
  const stray = [];
  (function walk(d) {
    for (const n of fs.readdirSync(d)) {
      const f = path.join(d, n);
      if (fs.statSync(f).isDirectory()) { walk(f); continue; }
      const rel = path.relative(JS, f);
      if (/\.js$/.test(n) && !Object.values(FILES).includes(rel) && /class="kbd">F[45]</.test(fs.readFileSync(f, "utf8"))) stray.push(rel);
    }
  })(JS);
  assert.deepStrictEqual(stray, []);
  const t = boot();
  assert.deepStrictEqual(Object.keys(t.ev("SC_FORMS")).sort(), Object.keys(EXPECT).sort());
};

exports["v142/نسخه و کش: ?v=142 برای shortcuts.js و goods.js، قفل کش و بستهٔ npm هم‌خوان"] = () => {
  assert.match(HTML, /\.\/js\/ui\/shortcuts\.js\?v=142/);
  assert.match(HTML, /\.\/js\/inventory\/goods\.js\?v=143/);   // v143: goods.js در بند ۶۵ دوباره تغییر کرد
  const lock = JSON.parse(fs.readFileSync(path.join(__dirname, "client_cache_lock.json"), "utf8"));
  for (const f of ["js/ui/shortcuts.js", "js/inventory/goods.js"]) {
    assert.strictEqual(lock.files[f].v, f === "js/inventory/goods.js" ? 143 : 142, f);
    assert.strictEqual(lock.files[f].sha256, crypto.createHash("sha256").update(fs.readFileSync(path.join(ROOT, "client", f), "utf8")).digest("hex").slice(0, 16), f);
  }
  assert.strictEqual(require(path.join(ROOT, "server", "package.json")).version, "155.0.0");
};

// ---------------------------------------------------------------- فروش کالا: بدون رند جمع، فقط رند قسط
const mkConn = (settings, log) => ({
  async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
  async query(sql, p) {
    sql = String(sql).replace(/\s+/g, " ").trim(); log.push({ sql, p });
    if (/FROM form_settings/.test(sql)) return [[{ data: JSON.stringify(settings) }]];
    if (/^SELECT code FROM personnel/.test(sql)) return [[{ code: "10" }]];
    if (/^SELECT status FROM personnel/.test(sql)) return [[{ status: "شاغل" }]];
    if (/FROM products WHERE id/.test(sql)) return [[{ id: 5, name: "یخچال", unit: "عدد", quantity: 100, default_installments: 0 }]];
    if (/COUNT\(\*\) AS c FROM goods_orders/.test(sql)) return [[{ c: 0 }]];
    if (/COUNT\(\*\) AS k FROM goods_orders/.test(sql)) return [[{ k: 0 }]];
    if (/^INSERT INTO goods_orders /.test(sql)) return [{ insertId: 77 }];
    return [[]];
  },
});
const postOrder = async (settings, body) => {
  const log = [], conn = mkConn(settings, log);
  H.setPool({ async getConnection() { return conn; }, async query(s, p) { return conn.query(s, p); } });
  const before = H.routers.length;
  H.load("routes/extras.js");
  const r = H.routers.slice(before).find((x) => x.handlers["POST /orders"]);
  const out = await H.run(r.handlers["POST /orders"], { body });
  return { out, log, ins: log.find((l) => /^INSERT INTO goods_orders /.test(l.sql)) };
};

exports["v142/سرور (ثبت): جمع کالا گرد نمی‌شود و حتی با roundGoods=۱٬۰۰۰٬۰۰۰ ذخیره‌شده همان مجموع تعداد×قیمت است؛ قسط طبق roundGoodsInst رند می‌شود"] = async () => {
  // ۱ × ۱٬۲۳۴٬۵۶۷ = ۱٬۲۳۴٬۵۶۷ ؛ ۴ قسط ← ۳۰۸٬۶۴۲ ← رند به بالا تا مضرب ۱٬۰۰۰٬۰۰۰ = ۱٬۰۰۰٬۰۰۰ (با ۲ قسط عملی)
  const r = await postOrder({ roundGoods: 1000000, roundGoodsInst: 1000000 }, { code: "10", date: "1405/07/21", installments: 4, downPayment: 0, items: [{ productId: 5, qty: 1, unitPrice: 1234567 }] });
  assert.strictEqual(r.out.status, 200, JSON.stringify(r.out.body));
  assert.strictEqual(r.out.body.total, 1234567, "جمع نباید به ۲٬۰۰۰٬۰۰۰ رند شود");
  assert.strictEqual(r.ins.p[3], 1234567, "ستون total در INSERT");
  assert.strictEqual(r.out.body.installmentAmount, 1000000, "قسط رند می‌شود");
  assert.strictEqual(r.out.body.installments, 2);
  assert.strictEqual(r.out.body.lastInstallmentAmount, 234567, "قسط آخر = مابه‌التفاوت (جمع دقیق حفظ می‌شود)");
  // با گام قسط ۱ (بدون رند قسط) هم جمع همان است و قسط‌ها دقیق‌اند
  const r2 = await postOrder({ roundGoods: 1000000, roundGoodsInst: 1 }, { code: "10", date: "1405/07/21", installments: 3, downPayment: 0, items: [{ productId: 5, qty: 1, unitPrice: 1000001 }] });
  assert.strictEqual(r2.out.body.total, 1000001);
  assert.strictEqual(r2.out.body.installmentAmount, 333334);
};

exports["v142/سرور (ویرایش): PUT هم جمع را رند نمی‌کند"] = async () => {
  const src = fs.readFileSync(path.join(ROOT, "server", "routes", "inventory.js"), "utf8");
  assert.ok(!/ceilStep\(built\.total/.test(src), "هیچ مسیری نباید جمع کالا را با ceilStep رند کند");
  assert.ok(!/rd\.roundGoods\b(?!Inst)/.test(src.replace(/rd\.roundGoodsInst/g, "")), "roundGoods دیگر خوانده نمی‌شود");
  assert.strictEqual((src.match(/rd\.roundGoodsInst/g) || []).length, 2, "قسط در POST و PUT طبق roundGoodsInst");
  assert.strictEqual((src.match(/total = built\.total/g) || []).length, 2, "POST و PUT");
};

// کلاینت: خلاصهٔ فرم (gdSummary) با کد واقعی goods.js
exports["v142/کلاینت (خلاصهٔ فرم کالا): جمع کل = مجموع اقلام بدون رند؛ قسط با گام قسط رند می‌شود"] = () => {
  const els = { "#gd-sum": { innerHTML: "" }, "#gd-down": { value: "0" } };
  const ctx = vm.createContext({});
  ctx.window = ctx;
  ctx.document = { querySelector: (s) => els[s] || null, addEventListener() {} };
  for (const f of ["core/boot.js", "core/state.js", "core/util.js"]) vm.runInContext(read(f), ctx, { filename: f });
  vm.runInContext("app.wk={cart:[{qty:1,unitPrice:1234567,n:4}]}", ctx);
  vm.runInContext(read("core/person-picker.js"), ctx, { filename: "core/person-picker.js" });
  // توابع محاسبهٔ واقعی workspace.js (بدون بقیهٔ فایل)
  const ws = read("core/workspace.js");
  const grab = (re) => ws.match(re)[0];
  vm.runInContext([grab(/const FS=\(\)=>.*\n/), grab(/const RS=\(\)=>.*\n/), grab(/const ceilStep=.*\n/), grab(/function planInst\([\s\S]*?\n}\n/), grab(/function planLinesC\([\s\S]*?\n}\n/)].join("\n"), ctx);
  vm.runInContext("app.fs={roundGoods:1000000,roundGoodsInst:1000000}", ctx);
  Object.assign(ctx, { enc: encodeURIComponent, showAlert() {}, xlsxExport() {} });
  vm.runInContext(read("inventory/goods.js"), ctx, { filename: "inventory/goods.js" });
  const fa = (n) => vm.runInContext(`fa(${n})`, ctx);
  vm.runInContext("gdSummary()", ctx);
  const html = els["#gd-sum"].innerHTML;
  assert.ok(html.includes(fa(1234567)), "جمع کل بدون رند: " + html);
  assert.ok(!html.includes(fa(2000000)), "نباید به ۲٬۰۰۰٬۰۰۰ رند شود");
  assert.ok(!/\+ رند/.test(html), "عبارت «جمع اقلام + رند» دیگر نمایش داده نمی‌شود");
  assert.ok(html.includes(fa(1000000)), "قسط رند‌شده: " + html);        // ۱٬۰۰۰٬۰۰۰ ؛ قسط آخر ۲۳۴٬۵۶۷
  assert.ok(html.includes(fa(234567)), "قسط آخر");
};
