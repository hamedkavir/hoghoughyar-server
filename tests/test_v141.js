// v141: تب «خلاصهٔ کالاهای فروش‌رفته» در صفحهٔ فروش کالا.
//   سرور: GET /api/inventory/orders?mode=prod (جمع هر کالا) — فقط با دیتابیس ساختگی
//   کلاینت: کد واقعی core/person-picker.js و inventory/goods.js در یک VM اجرا می‌شود (بدون مرورگر و بدون وابستگی)
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const H = require("./helpers");

const JS = path.join(__dirname, "..", "client", "js");
const read = (rel) => fs.readFileSync(path.join(JS, rel), "utf8");

// ---------------------------------------------------------------- سرور
const ordersHandler = () => {
  const before = H.routers.length;
  H.load("routes/extras.js");
  const r = H.routers.slice(before).find((x) => x.handlers["GET /orders"]);
  assert.ok(r, "مسیر GET /orders باید باشد");
  return r.handlers["GET /orders"];
};
const item = (o) => Object.assign({ oid: 1, code: "10", pid: 5, product_name: "یخچال", i_unit: "عدد", qty: "1", unit_price: "1000",
  pcode: "A1", pname: "یخچال", p_unit: "عدد", gname: "لوازم خانگی", deduction_code: "801" }, o);
const mkPool = (rows) => {
  const log = [];
  H.setPool({ async query(sql, p) { sql = String(sql).replace(/\s+/g, " ").trim(); log.push({ sql, p }); return [rows]; } });
  return log;
};
const ROWS = [
  // کالای ۵: سه سفارش، دو خریدار؛ قیمت واحد در سفارش دوم فرق دارد
  item({ oid: 1, code: "10", pid: 5, product_name: "یخچال قدیمی", qty: "1", unit_price: "1000" }),
  item({ oid: 1, code: "10", pid: 6, product_name: "گوشی", pcode: "M1", pname: "موبایل", p_unit: "عدد", gname: "موبایل", deduction_code: "802", qty: "2.50", unit_price: "3000" }),
  item({ oid: 2, code: "10", pid: 5, qty: "2", unit_price: "1200" }),
  item({ oid: 2, code: "10", pid: 7, product_name: "پارچه", pcode: "P1", pname: "پارچه", p_unit: "متر", gname: null, deduction_code: null, qty: "0.10", unit_price: "5000" }),
  item({ oid: 3, code: "2", pid: 5, qty: "1", unit_price: "1000" }),
  item({ oid: 3, code: "2", pid: 7, product_name: "پارچه", pcode: "P1", pname: "پارچه", p_unit: "متر", gname: null, deduction_code: null, qty: "0.20", unit_price: "5000" }),
  // کالای حذف‌شده از انبار: نام و واحد از نسخهٔ ثبت‌شده در قلم
  item({ oid: 3, code: "2", pid: 9, product_name: "برنج قدیمی", i_unit: "کیلو", qty: "3", unit_price: "400", pcode: null, pname: null, p_unit: null, gname: null, deduction_code: null }),
];

exports["v141/خلاصهٔ کالا (mode=prod): هر کالا یک ردیف با جمع تعداد/مبلغ، تعداد درخواست و خریدارِ متفاوت؛ مرتب بر اساس مبلغ نزولی"] = async () => {
  const log = mkPool(ROWS);
  const r = await H.run(ordersHandler(), { query: { mode: "prod", status: "all" } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.ok(/FROM goods_orders o JOIN goods_order_items i ON i\.order_id = o\.id/.test(log[0].sql));
  const b = r.body;
  assert.strictEqual(b.mode, "prod");
  assert.deepStrictEqual(b.rows.map((x) => [x.productId, x.code, x.name, x.unit, x.groupName, x.deductionCode, x.qty, x.orders, x.buyers, x.total, x.avgPrice]), [
    [6, "M1", "موبایل", "عدد", "موبایل", "802", 2.5, 1, 1, 7500, 3000],
    [5, "A1", "یخچال", "عدد", "لوازم خانگی", "801", 4, 3, 2, 1000 + 2400 + 1000, 1100],   // نام فعلی کالا، نه نسخهٔ قدیمیِ ثبت‌شده در قلم
    [7, "P1", "پارچه", "متر", "", "", 0.3, 2, 2, 500 + 1000, 5000],                       // 0.1+0.2 بدون خطای اعشاری
    [9, "", "برنج قدیمی", "کیلو", "", "", 3, 1, 1, 1200, 400],                              // کالای حذف‌شده
  ]);
  assert.strictEqual(b.total, 4);
  assert.deepStrictEqual(b.sums, { total: 7500 + 4400 + 1500 + 1200, count: 3, persons: 2, products: 4 });
};

exports["v141/خلاصهٔ کالا: پیش‌فرض فقط درخواست‌های فعال؛ فیلتر تاریخ در WHERE و پارامترها"] = async () => {
  let log = mkPool([]);
  let r = await H.run(ordersHandler(), { query: { mode: "prod" } });
  assert.strictEqual(r.status, 200);
  assert.ok(/WHERE o\.status = \?/.test(log[0].sql)); assert.deepStrictEqual(log[0].p, ["active"]);
  log = mkPool([]);
  r = await H.run(ordersHandler(), { query: { mode: "prod", from: "1405/01/01", to: "1405/12/29", status: "all" } });
  assert.strictEqual(r.status, 200);
  assert.ok(/o\.order_date >= \?/.test(log[0].sql) && /o\.order_date <= \?/.test(log[0].sql) && !/o\.status/.test(log[0].sql));
  assert.deepStrictEqual(log[0].p, ["1405/01/01", "1405/12/29"]);
};

exports["v141/خلاصهٔ کالا: نتیجهٔ خالی ← ردیف خالی و جمع‌های صفر؛ تاریخ نامعتبر ← ۴۰۰ بدون پرس‌وجو"] = async () => {
  let log = mkPool([]);
  let r = await H.run(ordersHandler(), { query: { mode: "prod" } });
  assert.deepStrictEqual(r.body.rows, []); assert.strictEqual(r.body.total, 0);
  assert.deepStrictEqual(r.body.sums, { total: 0, count: 0, persons: 0, products: 0 });
  log = mkPool([]);
  r = await H.run(ordersHandler(), { query: { mode: "prod", from: "1405-01-01" } });
  assert.strictEqual(r.status, 400); assert.strictEqual(log.length, 0);
};

exports["v141/حالت‌های قبلی (detail/agg) با افزودن prod تغییر نکرده‌اند: mode ناشناخته همان فهرست درخواست‌هاست"] = async () => {
  const log = [];
  H.setPool({ async query(sql, p) { sql = String(sql).replace(/\s+/g, " ").trim(); log.push({ sql, p }); return /COUNT\(\*\)/.test(sql) ? [[{ c: 0, total: 0 }]] : [[]]; } });
  const r = await H.run(ordersHandler(), { query: { mode: "detail", status: "all" } });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body.mode, "detail");
  assert.ok(/COUNT\(\*\) AS c, COALESCE\(SUM\(o\.total\),0\)/.test(log[0].sql));
};

// ---------------------------------------------------------------- کلاینت (کد واقعی در VM)
function loadClient({ tab = "form", person = null, apiImpl } = {}) {
  const els = { "#gp-body": { innerHTML: "" }, "#wk-goods": { innerHTML: "" }, "#gp-from": { value: "" }, "#gp-to": { value: "" }, "#gp-st": { value: "active" } };
  const listeners = [], calls = { api: [], alerts: [], xlsx: [] };
  const ctx = vm.createContext({});
  ctx.window = ctx;
  ctx.document = { querySelector: (s) => els[s] || null, addEventListener: (t, f, c) => listeners.push({ t, f, c }) };
  for (const f of ["core/boot.js", "core/state.js", "core/util.js"]) vm.runInContext(read(f), ctx, { filename: f });
  vm.runInContext("app.wk={cart:[]}", ctx);
  vm.runInContext(read("core/person-picker.js"), ctx, { filename: "core/person-picker.js" });
  Object.assign(ctx, {
    enc: encodeURIComponent,
    api: async (m, u, b) => { calls.api.push([m, u, b]); return apiImpl ? apiImpl(m, u, b) : {}; },
    showAlert: (m) => calls.alerts.push(m),
    xlsxExport: async (...a) => { calls.xlsx.push(a); },
  });
  vm.runInContext(read("inventory/goods.js"), ctx, { filename: "inventory/goods.js" });
  const ev = (code) => vm.runInContext(code, ctx);
  ev(`setWkTab("goods", ${JSON.stringify(tab)}); app.wk.person=${JSON.stringify(person)}; app.page="goods";`);
  const tick = () => new Promise((r) => setImmediate(r));
  return { ctx, els, listeners, calls, ev, tick, act: (a) => ctx.goodsAction({ dataset: { act: a } }) };
}
const RESP = {
  mode: "prod", total: 2,
  rows: [
    { productId: 6, code: "M1", name: "موبایل <b>x</b>", unit: "عدد", groupName: "موبایل", deductionCode: "802", qty: 2.5, orders: 1, buyers: 1, total: 7500000, avgPrice: 3000000 },
    { productId: 9, code: "", name: "برنج", unit: "", groupName: "", deductionCode: "", qty: 3, orders: 2, buyers: 2, total: 1200, avgPrice: 400 },
  ],
  sums: { total: 7501200, count: 3, persons: 2, products: 2 },
};

exports["v141/تب سوم: pageTabs سه دکمه (form/rep/rec) با برچسب تازه دارد و دکمهٔ فعال تب جاری است"] = () => {
  const c = loadClient({ tab: "rec" });
  const html = c.ev('pageTabs("goods")');
  assert.deepStrictEqual([...html.matchAll(/data-wktab="goods:(\w+)"/g)].map((m) => m[1]), ["form", "rep", "rec"]);
  assert.ok(/data-wktab="goods:rec" class="on">خلاصهٔ کالاهای فروش‌رفته</.test(html));
  assert.strictEqual((html.match(/class="on"/g) || []).length, 1);
  // سایر صفحه‌ها دست‌نخورده‌اند
  assert.strictEqual((c.ev('pageTabs("advance")').match(/data-wktab/g) || []).length, 2);
  assert.strictEqual((c.ev('pageTabs("mehr")').match(/data-wktab/g) || []).length, 5);
};

exports["v141/renderGoods در تب rec: بدون انتخاب فرد هم فیلترها را می‌سازد و جمع کالاها را از mode=prod می‌گیرد و می‌نویسد"] = async () => {
  const c = loadClient({ tab: "rec", person: null, apiImpl: () => RESP });
  await c.ev("renderGoods()");
  await c.tick();
  assert.ok(/id="gp-from"/.test(c.els["#wk-goods"].innerHTML) && /id="gp-to"/.test(c.els["#wk-goods"].innerHTML) && /id="gp-st"/.test(c.els["#wk-goods"].innerHTML));
  assert.ok(/data-act="gp-filter"/.test(c.els["#wk-goods"].innerHTML) && /data-act="gp-xlsx"/.test(c.els["#wk-goods"].innerHTML));
  assert.deepStrictEqual(c.calls.api, [["GET", "/api/inventory/orders?status=active&mode=prod", undefined]]);
  const body = c.els["#gp-body"].innerHTML;
  assert.ok(body.includes("موبایل &lt;b&gt;x&lt;/b&gt;"), "نام کالا باید Escape شود");
  assert.ok(!body.includes("<b>x</b>"));
  assert.ok(body.includes("بدون گروه"), "کالای بدون گروه");
  assert.ok(body.includes((7501200).toLocaleString("fa-IR")), "جمع مبلغ فروش");
  assert.ok(body.includes((7500000).toLocaleString("fa-IR")) && body.includes((3000000).toLocaleString("fa-IR")));
  assert.strictEqual((body.match(/<tr><td>/g) || []).length, 2, "دو ردیف دادهٔ کالا (سرستون جدا)");
};

exports["v141/خلاصهٔ کالا: فیلتر ارقام فارسی ← لاتین؛ تاریخ نامعتبر خطا می‌دهد و درخواستی نمی‌فرستد"] = async () => {
  const c = loadClient({ tab: "rec", apiImpl: () => RESP });
  c.els["#gp-from"].value = "۱۴۰۵/۰۷/۰۱"; c.els["#gp-to"].value = "1405/07/30"; c.els["#gp-st"].value = "all";
  await c.act("gp-filter");
  const E = encodeURIComponent;
  assert.deepStrictEqual(c.calls.api.map((x) => x[1]), [`/api/inventory/orders?status=all&from=${E("1405/07/01")}&to=${E("1405/07/30")}&mode=prod`]);
  c.calls.api.length = 0;
  c.els["#gp-from"].value = "1405-07-01";
  await c.act("gp-filter");
  assert.strictEqual(c.calls.api.length, 0);
  assert.ok(c.calls.alerts.some((m) => /1405\/07\/01/.test(m)), "پیام قالب تاریخ");
};

exports["v141/خلاصهٔ کالا: خروجی اکسل — ستون‌ها و ردیف‌ها؛ نتیجهٔ خالی ← پیام و بدون فایل؛ سرور قدیمی ← پیام روشن"] = async () => {
  let c = loadClient({ tab: "rec", apiImpl: () => RESP });
  await c.act("gp-xlsx");
  assert.strictEqual(c.calls.xlsx.length, 1);
  const [fn, sheet, H_, rows, widths] = JSON.parse(JSON.stringify(c.calls.xlsx[0]));   // آرایه‌های ساخته‌شده در VM prototype دیگری دارند؛ برای deepStrictEqual هم‌دنیا می‌شوند
  assert.ok(/^kholase-kala-\d{4}-\d{2}-\d{2}\.xlsx$/.test(fn), fn);
  assert.strictEqual(sheet, "خلاصهٔ کالاهای فروش‌رفته");
  assert.deepStrictEqual(H_, ["کد کالا", "نام کالا", "گروه کالا", "کد کسر کالا", "واحد", "تعداد فروش‌رفته", "تعداد درخواست", "تعداد خریدار", "میانگین قیمت واحد", "جمع مبلغ"]);
  assert.strictEqual(widths.length, H_.length);
  assert.deepStrictEqual(rows[0], ["M1", "موبایل <b>x</b>", "موبایل", "802", "عدد", 2.5, 1, 1, 3000000, 7500000]);
  assert.deepStrictEqual(rows[1], ["", "برنج", "بدون گروه", "", "", 3, 2, 2, 400, 1200]);   // خروجی خام (بدون Escape HTML)
  // خالی
  c = loadClient({ tab: "rec", apiImpl: () => ({ mode: "prod", rows: [], total: 0, sums: { total: 0, count: 0, persons: 0, products: 0 } }) });
  await c.act("gp-xlsx");
  assert.strictEqual(c.calls.xlsx.length, 0); assert.strictEqual(c.calls.alerts.length, 1);
  // سرور قدیمی (mode ناشناخته ← پاسخ detail بدون rows)
  c = loadClient({ tab: "rec", apiImpl: () => ({ mode: "detail", items: [], total: 0 }) });
  await c.act("gp-xlsx");
  assert.strictEqual(c.calls.xlsx.length, 0); assert.ok(c.calls.alerts.some((m) => /نسخهٔ سرور/.test(m)));
};

exports["v141/F4/F5 فقط در تب «درخواست کالا» ثبت می‌کند؛ در تب‌های rep و rec هیچ کاری نمی‌کند"] = async () => {
  for (const tab of ["rec", "rep"]) {
    const c = loadClient({ tab, person: { code: "1", status: "شاغل" } });
    c.ev('app.wk.cart=[{productId:1,qty:1,unitPrice:10,n:1}]');
    await c.act("gd-save"); await c.act("gd-saveprint");
    assert.strictEqual(c.calls.api.length, 0, `تب ${tab}: نباید درخواستی ثبت شود`);
    assert.strictEqual(c.calls.alerts.length, 0, `تب ${tab}: نباید پیامی بیاید`);
    assert.strictEqual(c.ev("app.wk.cart.length"), 1, `تب ${tab}: سبد دست‌نخورده می‌ماند`);
  }
  // در تب فرم، محافظ مانع نیست: سبد خالی ← خطای همیشگی «حداقل یک کالا»
  const f = loadClient({ tab: "form", person: { code: "1", status: "شاغل" } });
  await f.act("gd-save");
  assert.ok(f.calls.alerts.some((m) => /حداقل یک کالا/.test(m)));
};

exports["v141/مسدودسازی وظیفه‌بگیر/قطع رابطه: فقط تب فرم؛ دکمه‌های تب‌های گزارش و خلاصه بلاک نمی‌شوند"] = () => {
  const click = (c, status) => {
    const out = { alerted: [], stopped: false };
    const card = { classList: { contains: () => false }, contains: () => true };
    const root = { querySelectorAll: () => [card] };
    const btn = { closest: (s) => (/^#page-/.test(s) ? root : btn) };
    const e = { target: { closest: (s) => (/btn-main/.test(s) ? btn : null) }, stopImmediatePropagation() { out.stopped = true; }, preventDefault() {} };
    c.ev(`app.wk.person={code:"1",status:${JSON.stringify(status)}}`);
    const before = c.calls.alerts.length;
    for (const l of c.listeners.filter((x) => x.t === "click")) l.f(e);
    out.alerted = c.calls.alerts.slice(before);
    return out;
  };
  for (const status of ["وظیفه‌بگیر", "قطع رابطه"]) {
    for (const tab of ["rec", "rep"]) {
      const c = loadClient({ tab, person: { code: "1", status } });
      const o = click(c, status);
      assert.ok(!o.stopped && o.alerted.length === 0, `${status}/${tab}: نباید مسدود شود`);
    }
    const c = loadClient({ tab: "form", person: { code: "1", status } });
    const o = click(c, status);
    assert.ok(o.stopped && o.alerted.length === 1, `${status}/form: باید مسدود شود`);
  }
};
