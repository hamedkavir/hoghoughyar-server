// v143 (بند ۶۵ PLAN.md): جمع مبلغ اقلام در گزارش‌های تجمیعی کالا (mode=agg و mode=prod) دقیقاً با مبلغ ثبت‌شدهٔ سفارش سازگار است.
// همهٔ آزمون‌ها منطق واقعی را اجرا می‌کنند: هندلرهای واقعی routes/inventory.js با pool ساختگی، ماژول واقعی server/goodsAmounts.js و
// کد واقعی client/js/inventory/goods.js در VM. هیچ آزمونی فقط وجود نام تابع یا عبارتی را در فایل نمی‌سنجد (جز هم‌خوانی نسخه/کش).
// مقادیر مورد انتظار در آزمون‌های «جدولی» با دست و مستقل از پیاده‌سازی حساب شده‌اند.
const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const H = require("./helpers");

const ROOT = path.join(__dirname, "..");
const JS = path.join(ROOT, "client", "js");
const read = (rel) => fs.readFileSync(path.join(JS, rel), "utf8");
const { allocate, parseDecimal, rowsAmounts } = require("../server/goodsAmounts");
const norm = (s) => String(s).replace(/\s+/g, " ").trim();
const sum = (a) => a.reduce((x, y) => x + y, 0);

// ------------------------------------------------------------------ زیرساخت: گزارش‌های سرور
const ordersHandler = () => {
  const before = H.routers.length;
  H.load("routes/extras.js");
  const r = H.routers.slice(before).find((x) => x.handlers["GET /orders"]);
  assert.ok(r, "مسیر GET /orders باید باشد");
  return r.handlers["GET /orders"];
};
// پرس‌وجوی گزارش را به pool ساختگی می‌دهد و همهٔ SQLها را برای بررسی «فقط خواندن» نگه می‌دارد
async function report(mode, rows) {
  const log = [];
  H.setPool({ async query(sql, p) { log.push({ sql: norm(sql), p }); return [rows]; } });
  const r = await H.run(ordersHandler(), { query: { mode, status: "all", all: "1" } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.ok(log.every((l) => /^SELECT\b/i.test(l.sql)), "گزارش فقط می‌خواند: " + log.map((l) => l.sql.slice(0, 30)));
  return r.body;
}
const PEOPLE = { "10": ["علی", "رضایی", "111"], "20": ["مریم", "کریمی", "222"], "30": ["رضا", "احمدی", "333"] };
const GROUPS = { 1: ["لوازم خانگی", "801"], 2: ["موبایل", "802"], 3: [null, null] };
// ردیف SQL یک قلم؛ qty عدد است (mysql2 با decimalNumbers: true) مگر آنکه آزمون رشته بدهد
const mk = (oid, iid, code, oTotal, pid, gid, qty, price) => ({
  oid, iid, code, o_total: oTotal, o_inst: 0, first_name: PEOPLE[code][0], last_name: PEOPLE[code][1], national_id: PEOPLE[code][2],
  pid, product_name: "کالا" + pid, i_unit: "عدد", pcode: "P" + pid, pname: "کالا" + pid, p_unit: "عدد",
  qty, unit_price: price, i_inst: null, gid: gid === 3 ? null : gid, gname: GROUPS[gid][0], deduction_code: GROUPS[gid][1],
});
// آزمون‌های پایین مستقیماً مبلغ سفارش را قبل از اصلاح v143 هم می‌شناسند: رفتار قدیمی = گرد جدای هر قلم
const oldPerItem = (rows) => sum(rows.map((r) => Math.round(Number(r.qty) * Number(r.unit_price))));
const grand = (b) => b.sums.total;
const rowsTotal = (b) => sum(b.rows.map((r) => r.total));

// ------------------------------------------------------------------ ۱) دو قلم با تعداد اعشاری و مجموع خام صحیح
exports["v143/(۱) دو قلم اعشاری با مجموع خام صحیح: جمع agg و prod = مبلغ ثبت‌شدهٔ سفارش (روش قدیمی ۱۰۰۲ می‌داد)"] = async () => {
  const rows = [mk(1, 1, "10", 1001, 5, 1, 0.5, 1001), mk(1, 2, "10", 1001, 6, 2, 0.5, 1001)];
  assert.strictEqual(oldPerItem(rows), 1002, "پیش‌شرط آزمون: گرد جدای هر قلم ۱۰۰۲ می‌شود");
  const agg = await report("agg", rows), prod = await report("prod", rows);
  assert.strictEqual(grand(agg), 1001); assert.strictEqual(rowsTotal(agg), 1001);
  assert.strictEqual(grand(prod), 1001); assert.strictEqual(rowsTotal(prod), 1001);
  // قلم با id کوچک‌تر یک ریال اضافه می‌گیرد (تساوی باقی‌مانده‌ها)
  assert.deepStrictEqual(prod.rows.map((r) => [r.productId, r.total]).sort((a, b) => a[0] - b[0]), [[5, 501], [6, 500]]);
  assert.strictEqual(agg.sums.count, 1); assert.strictEqual(prod.sums.count, 1);
};

// ------------------------------------------------------------------ ۲) چند قلم با مجموع خام اعشاری
exports["v143/(۲) چند قلم با مجموع خام اعشاری: جمع = گرد(مجموع خام)؛ بزرگ‌ترین باقی‌مانده‌ها یک ریال می‌گیرند و هر قلم کمتر از یک ریال از مقدار خام فاصله دارد"] = async () => {
  // خام‌ها: ۵۰۰٫۵ ، ۲۵۰٫۲۵ ، ۳۹۹۱٫۳۳ ، ۶۹٫۹۳ ؛ مجموع ۴۸۱۲٫۰۱ ← مبلغ سفارش ۴۸۱۲. پایه‌ها ۵۰۰+۲۵۰+۳۹۹۱+۶۹ = ۴۸۱۰ ← ۲ ریال اختلاف:
  // بزرگ‌ترین باقی‌مانده‌ها ۰٫۹۳ (قلم ۴) و ۰٫۵ (قلم ۱) ← ۵۰۱ ، ۲۵۰ ، ۳۹۹۱ ، ۷۰
  const rows = [mk(3, 5, "20", 4812, 5, 1, 0.5, 1001), mk(3, 6, "20", 4812, 7, 3, 0.25, 1001), mk(3, 7, "20", 4812, 8, 1, 1.33, 3001), mk(3, 8, "20", 4812, 9, 2, 0.07, 999)];
  const prod = await report("prod", rows), agg = await report("agg", rows);
  assert.deepStrictEqual(Object.fromEntries(prod.rows.map((r) => [r.productId, r.total])), { 5: 501, 7: 250, 8: 3991, 9: 70 });
  assert.strictEqual(grand(prod), 4812); assert.strictEqual(grand(agg), 4812); assert.strictEqual(rowsTotal(agg), 4812);
  assert.strictEqual(sum(rowsAmounts(rows)), 4812);
  // سفارش دومی که در آن گرد جدای هر قلم واقعاً اختلاف می‌سازد: خام‌ها ۵۰۰٫۵ ، ۵۰۱٫۵ ، ۲۵۰٫۲۵ ← مجموع ۱۲۵۲٫۲۵ ← ۱۲۵۲ (قدیمی: ۵۰۱+۵۰۲+۲۵۰ = ۱۲۵۳)
  // پایه‌ها ۵۰۰+۵۰۱+۲۵۰ = ۱۲۵۱ ← ۱ ریال اختلاف ← به قلم با باقی‌مانده ۰٫۵ و id کوچک‌تر (قلم ۱) می‌رسد ← ۵۰۱ ، ۵۰۱ ، ۲۵۰
  const rows2 = [mk(7, 30, "20", 1252, 5, 1, 0.5, 1001), mk(7, 31, "20", 1252, 6, 2, 0.5, 1003), mk(7, 32, "20", 1252, 7, 3, 0.25, 1001)];
  assert.strictEqual(oldPerItem(rows2), 1253, "پیش‌شرط: روش قدیمی ۱۲۵۳ می‌داد");
  const p2 = await report("prod", rows2), a2 = await report("agg", rows2);
  assert.deepStrictEqual(Object.fromEntries(p2.rows.map((r) => [r.productId, r.total])), { 5: 501, 6: 501, 7: 250 });
  assert.strictEqual(grand(p2), 1252); assert.strictEqual(grand(a2), 1252); assert.strictEqual(rowsTotal(a2), 1252);
};

// ------------------------------------------------------------------ ۳) تعداد صحیح: بدون تغییر رفتاری
exports["v143/(۳) سفارش با تعداد صحیح: مبلغ هر قلم دقیقاً تعداد×قیمت و نتیجه با روش قدیمی یکی است"] = async () => {
  const rows = [mk(2, 3, "10", 5000, 5, 1, 2, 1000), mk(2, 4, "10", 5000, 7, 3, 1, 3000)];
  assert.deepStrictEqual(rowsAmounts(rows), [2000, 3000]);
  const prod = await report("prod", rows);
  assert.deepStrictEqual(Object.fromEntries(prod.rows.map((r) => [r.productId, r.total])), { 5: 2000, 7: 3000 });
  assert.strictEqual(grand(prod), oldPerItem(rows));
  // رشته‌ای (decimalNumbers خاموش) هم همان نتیجه
  const asStr = rows.map((r) => ({ ...r, qty: String(r.qty) + ".00", unit_price: String(r.unit_price), o_total: String(r.o_total) }));
  assert.deepStrictEqual(rowsAmounts(asStr), [2000, 3000]);
};

// ------------------------------------------------------------------ ۴) چند قلم هم‌قیمت: تخصیص قطعی
exports["v143/(۴) اقلام هم‌قیمت: دو ریال اختلاف به دو قلم با id کوچک‌تر می‌رسد و ترتیب رکوردهای ورودی هیچ اثری ندارد"] = async () => {
  // چهار قلم ۰٫۵ × ۱۰۰۱ = ۵۰۰٫۵ ؛ مجموع ۲۰۰۲ ؛ پایه‌ها ۲۰۰۰ ← قلم‌های ۱۰ و ۱۱ یک ریال می‌گیرند
  const base = [mk(5, 10, "30", 2002, 5, 1, 0.5, 1001), mk(5, 11, "30", 2002, 6, 2, 0.5, 1001), mk(5, 12, "30", 2002, 7, 3, 0.5, 1001), mk(5, 13, "30", 2002, 8, 1, 0.5, 1001)];
  const expectByIid = { 10: 501, 11: 501, 12: 500, 13: 500 };
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const pr = await report("prod", base);
  assert.deepStrictEqual(Object.fromEntries(pr.rows.map((r) => [r.productId, r.total])), { 5: 501, 6: 501, 7: 500, 8: 500 }, "مسیر واقعی گزارش");
  assert.strictEqual(grand(pr), 2002, "روش قدیمی ۲۰۰۴ می‌داد");
  const ref = JSON.stringify(pr);
  for (let t = 0; t < 8; t++) {
    const rows = base.slice().sort(() => rnd() - 0.5);
    const am = rowsAmounts(rows);
    rows.forEach((r, i) => assert.strictEqual(am[i], expectByIid[r.iid], `iid ${r.iid}`));
    assert.strictEqual(JSON.stringify(await report("prod", rows)), ref, "خروجی گزارش به ترتیب رکوردها وابسته است");
  }
  // مرتب‌سازی با id است، نه با موقعیت: id ها وارونه ← قلم با id کوچک‌تر (آخر آرایه) می‌گیرد
  assert.deepStrictEqual(rowsAmounts([{ ...base[0], iid: 99 }, { ...base[1], iid: 98 }, { ...base[2], iid: 97 }, { ...base[3], iid: 96 }]), [500, 500, 501, 501]);
};

// ------------------------------------------------------------------ ۵) سفارش قدیمی با گردکردن پیشین (roundGoods)
exports["v143/(۵) سفارش قدیمیِ رندشده: اختلاف به هیچ قلمی اضافه نمی‌شود، رفتار قبلی حفظ می‌شود و هیچ نوشتنی در دیتابیس نیست"] = async () => {
  // الف) یک قلم ۱٬۲۳۴٬۵۶۷؛ جمع ثبت‌شده با roundGoods=۱٬۰۰۰٬۰۰۰ برابر ۲٬۰۰۰٬۰۰۰
  // ب) دو قلم ۰٫۵×۱۰۰۱؛ جمع ثبت‌شده ۱٬۰۰۰٬۰۰۰ (رند به بالا) — مجموع خام فقط ۱۰۰۱
  const A = [mk(4, 9, "20", 2000000, 6, 2, 1, 1234567)];
  const B = [mk(6, 20, "10", 1000000, 5, 1, 0.5, 1001), mk(6, 21, "10", 1000000, 6, 2, 0.5, 1001)];
  assert.deepStrictEqual(rowsAmounts(A), [1234567], "مبلغ خام قلم؛ نه ۲٬۰۰۰٬۰۰۰");
  assert.deepStrictEqual(rowsAmounts(B), [501, 501], "همان گرد جدای هر قلم قدیمی");
  assert.strictEqual(allocate([{ id: 9, qty: 1, price: 1234567 }], 2000000).mode, "legacy");
  assert.strictEqual(allocate([{ id: 1, qty: 0.5, price: 1001 }, { id: 2, qty: 0.5, price: 1001 }], 1001).mode, "allocated");
  // در گزارش‌ها، آمیخته با سفارش جدید: جدید تطبیق می‌کند، قدیمی همان رفتار پیشین
  const NEW = [mk(1, 1, "10", 1001, 5, 1, 0.5, 1001), mk(1, 2, "10", 1001, 6, 2, 0.5, 1001)];
  const rows = [...NEW, ...A, ...B];
  const prod = await report("prod", rows), agg = await report("agg", rows);
  const expect = 1001 + 1234567 + 1002;
  assert.strictEqual(grand(prod), expect); assert.strictEqual(grand(agg), expect);
  assert.strictEqual(rowsTotal(prod), expect); assert.strictEqual(rowsTotal(agg), expect);
  // قلمِ هیچ سفارشی از بالاترین گردِ ممکنِ خودش (سقف = ceil خام) بیشتر نشده است
  rows.forEach((r, i) => assert.ok(rowsAmounts(rows)[i] <= Math.ceil(r.qty * r.unit_price), "اختلاف قدیمی به یک قلم افزوده شد"));
  // ردیف‌های بدون o_total (دادهٔ ناقص) هم همان رفتار قدیمی را دارند
  const noTotal = NEW.map((r) => { const c = { ...r }; delete c.o_total; return c; });
  assert.deepStrictEqual(rowsAmounts(noTotal), [501, 501]);
};

// ------------------------------------------------------------------ ۶) برابری agg و prod برای اقلام یکسان (با دستی‌ترین مبلغ‌های مورد انتظار)
const DATASET = [
  // oid, iid, code, o_total, pid, gid, qty, price, انتظار
  [1, 1, "10", 1001, 5, 1, 0.5, 1001, 501], [1, 2, "10", 1001, 6, 2, 0.5, 1001, 500],
  [2, 3, "10", 5000, 5, 1, 2, 1000, 2000], [2, 4, "10", 5000, 7, 3, 1, 3000, 3000],
  [3, 5, "20", 4812, 5, 1, 0.5, 1001, 501], [3, 6, "20", 4812, 7, 3, 0.25, 1001, 250], [3, 7, "20", 4812, 8, 1, 1.33, 3001, 3991], [3, 8, "20", 4812, 9, 2, 0.07, 999, 70],
  [4, 9, "20", 2000000, 6, 2, 1, 1234567, 1234567],                                                       // قدیمیِ رندشده
  [5, 10, "30", 2002, 5, 1, 0.5, 1001, 501], [5, 11, "30", 2002, 6, 2, 0.5, 1001, 501], [5, 12, "30", 2002, 7, 3, 0.5, 1001, 500], [5, 13, "30", 2002, 8, 1, 0.5, 1001, 500],
];
const dsRows = () => DATASET.map((d) => mk(...d.slice(0, 8)));
exports["v143/(۶) agg و prod برای همان اقلام: جمع کل، جمع هر کالا و جمع هر (فرد، گروه) با جدول مورد انتظار یکی است"] = async () => {
  const rows = dsRows();
  const prod = await report("prod", rows), agg = await report("agg", rows);
  const exp = (key) => { const m = {}; DATASET.forEach((d) => { const k = key(d); m[k] = (m[k] || 0) + d[8]; }); return m; };
  const GRAND = sum(DATASET.map((d) => d[8]));
  assert.strictEqual(GRAND, 1001 + 5000 + 4812 + 2002 + 1234567);      // جمع سفارش‌های جدید + مبلغ خام سفارش قدیمی
  assert.strictEqual(grand(prod), GRAND); assert.strictEqual(grand(agg), GRAND);
  assert.strictEqual(rowsTotal(prod), GRAND); assert.strictEqual(rowsTotal(agg), GRAND);
  assert.deepStrictEqual(Object.fromEntries(prod.rows.map((r) => [r.productId, r.total])), exp((d) => d[4]));
  assert.deepStrictEqual(Object.fromEntries(agg.rows.map((r) => [r.code + "|" + (r.groupId || 0), r.total])), exp((d) => d[2] + "|" + (d[5] === 3 ? 0 : d[5])));
  // جمع هر گروه در prod = جمع همان گروه (روی همهٔ افراد) در agg
  const byGroup = (rs, f) => { const m = {}; rs.forEach((r) => { const k = f(r); m[k] = (m[k] || 0) + r.total; }); return m; };
  assert.deepStrictEqual(byGroup(prod.rows, (r) => r.groupName), byGroup(agg.rows, (r) => r.groupName));
  // هر سفارشِ غیرقدیمی به‌تنهایی: جمع هر دو گزارش = o_total
  for (const oid of [1, 2, 3, 5]) {
    const one = rows.filter((r) => r.oid === oid), tot = one[0].o_total;
    assert.strictEqual(grand(await report("agg", one)), tot, "agg سفارش " + oid); assert.strictEqual(grand(await report("prod", one)), tot, "prod سفارش " + oid);
  }
  // ترتیب رکوردهای ورودی بی‌اثر است
  const rev = rows.slice().reverse();
  assert.deepStrictEqual((await report("prod", rev)).rows, prod.rows);
  assert.deepStrictEqual((await report("agg", rev)).rows, agg.rows);
};

// ------------------------------------------------------------------ ماژول: ویژگی‌ها روی داده‌های تصادفی (seed ثابت ← قابل تکرار)
const prng = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// تولید سفارش: تعداد با ≤۲ رقم اعشار (مانند DECIMAL(14,2))، قیمت صحیح؛ بخشی از اقلام هم‌قیمت تا تساوی زیاد رخ دهد
function genOrder(rnd) {
  const n = 1 + Math.floor(rnd() * 6), samePrice = rnd() < 0.35, p0 = Math.floor(rnd() * 2000000), items = [];
  for (let i = 0; i < n; i++) items.push({ id: 100 + i * 3 + Math.floor(rnd() * 3), q100: 1 + Math.floor(rnd() * 99999), price: samePrice ? p0 : Math.floor(rnd() * 2000000) });
  return items;
}
const dec2 = (q100) => (q100 / 100);                                              // عددی که mysql2 برای DECIMAL(14,2) می‌دهد
const raw100 = (it) => it.q100 * it.price;                                         // ≤ ۱۰۰٬۰۰۰ × ۲٬۰۰۰٬۰۰۰ = ۲۰۰ میلیارد ← صحیحِ امنِ Number
// داور مستقل (فقط عدد صحیح Number؛ بدون BigInt) — همان تعریف روش با کدی جدا
function oracle(items, total) {
  const fl = items.map((it) => Math.floor(raw100(it) / 100)), rm = items.map((it) => raw100(it) % 100);
  let extra = total - sum(fl);
  const ord = items.map((_, i) => i).sort((a, b) => rm[b] - rm[a] || items[a].id - items[b].id);
  const out = fl.slice(); for (let j = 0; j < extra; j++) out[ord[j]]++;
  return out;
}
const call = (items, total) => allocate(items.map((it) => ({ id: it.id, qty: dec2(it.q100), price: it.price })), total);

exports["v143/ماژول (تصادفی، ۳۰۰۰ سفارش): مجموع = مبلغ ثبت‌شده، هر قلم <۱ ریال از خام فاصله دارد، با داور مستقل یکی است، و ترتیب ورودی اثری ندارد"] = () => {
  const rnd = prng(143);
  let ties = 0, withExtra = 0;
  for (let k = 0; k < 3000; k++) {
    const items = genOrder(rnd), S100 = sum(items.map(raw100)), T = Math.floor((S100 + 50) / 100);
    const r = call(items, T);
    assert.strictEqual(r.mode, "allocated");
    assert.strictEqual(sum(r.amounts), T, "جمع قلم‌ها ≠ مبلغ سفارش");
    items.forEach((it, i) => assert.ok(Math.abs(r.amounts[i] * 100 - raw100(it)) < 100, "قلم بیش از یک ریال از مقدار خام فاصله دارد"));
    assert.deepStrictEqual(r.amounts, oracle(items, T), "با داور مستقل فرق دارد");
    // تعداد صحیح ← بدون هیچ اختلاف: دقیقاً تعداد×قیمت
    if (items.every((it) => it.q100 % 100 === 0)) assert.deepStrictEqual(r.amounts, items.map((it) => (it.q100 / 100) * it.price));
    // جابه‌جایی ترتیب ورودی (id ها همراه می‌مانند) ← مبلغ هر id ثابت
    const perm = items.map((it, i) => [it, rnd()]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
    const r2 = call(perm, T), byId = (its, am) => Object.fromEntries(its.map((it, i) => [it.id, am[i]]));
    assert.deepStrictEqual(byId(perm, r2.amounts), byId(items, r.amounts));
    if (new Set(items.map((it) => raw100(it) % 100)).size < items.length) ties++;
    if (T * 100 !== S100) withExtra++;
  }
  assert.ok(ties > 300 && withExtra > 1500, `پوشش آزمون ناکافی: ties=${ties} withExtra=${withExtra}`);   // آزمون واقعاً تساوی و باقی‌مانده را دیده است
};

exports["v143/ماژول: مبلغ ثبت‌شده در تلورانس نیم ریال (نویز اعشاری JS در ثبت) هم تخصیص می‌یابد؛ فراتر از آن سفارش «قدیمی» است و تخصیص نمی‌شود"] = () => {
  const rnd = prng(2026);
  let ties = 0, legacy = 0;
  for (let k = 0; k < 2000; k++) {
    const items = genOrder(rnd), S100 = sum(items.map(raw100));
    // نقطهٔ تساوی: خامِ مجموع دقیقاً x.۵ ← هر دو T=کف و T=سقف مجاز است
    if (S100 % 100 === 50) {
      ties++;
      for (const T of [Math.floor(S100 / 100), Math.floor(S100 / 100) + 1]) { const r = call(items, T); assert.strictEqual(r.mode, "allocated"); assert.strictEqual(sum(r.amounts), T); }
    }
    // رند به بالا با گام ۱٬۰۰۰ یا ۱٬۰۰۰٬۰۰۰ مانند roundGoods قدیمی؛ اگر بیش از نیم ریال بالا رفت باید «قدیمی» باشد
    for (const step of [1000, 1000000]) {
      const T = Math.ceil(Math.round(S100 / 100) / step) * step, r = call(items, T);
      if (Math.abs(T * 100 - S100) * 2 > 100) {
        legacy++;
        assert.strictEqual(r.mode, "legacy");
        assert.deepStrictEqual(r.amounts, items.map((it) => Math.floor((raw100(it) + 50) / 100)), "قدیمی باید گرد هر قلم باشد");
        r.amounts.forEach((a, i) => assert.ok(a <= Math.ceil(raw100(items[i]) / 100), "اختلاف قدیمی به قلمی اضافه شد"));
      }
    }
  }
  assert.ok(ties > 20 && legacy > 1000, `پوشش ناکافی: ties=${ties} legacy=${legacy}`);
  // نمونهٔ واقعی نویز: 1.15 × 50 = 57.5 ؛ JS آن را 57.49999999999999 می‌دهد (Math.round ← 57)
  assert.strictEqual(1.15 * 50, 57.49999999999999);
  assert.deepStrictEqual(allocate([{ id: 1, qty: 1.15, price: 50 }], 57).amounts, [57]);
  assert.deepStrictEqual(allocate([{ id: 1, qty: 1.15, price: 50 }], 58).amounts, [58]);
};

exports["v143/ماژول: ورودی‌های ناقص یا نامعتبر هرگز استثنا نمی‌دهند و به رفتار قدیمی برمی‌گردند؛ parseDecimal دقیق است"] = () => {
  assert.deepStrictEqual(allocate([], 0), { mode: "legacy", amounts: [] });
  for (const bad of [undefined, null, "", "abc", NaN, Infinity, -5, "12.5", 1001.5]) {
    const r = allocate([{ id: 1, qty: "0.50", price: "1001" }, { id: 2, qty: "0.50", price: "1001" }], bad);
    assert.strictEqual(r.mode, "legacy", "total=" + String(bad)); assert.deepStrictEqual(r.amounts, [501, 501]);
  }
  assert.doesNotThrow(() => allocate([{ id: 1, qty: "x", price: 5 }, { id: 2, qty: 2, price: 5 }], 10));
  assert.deepStrictEqual(allocate([{ id: 1, qty: "x", price: 5 }, { id: 2, qty: 2, price: 5 }], 10).amounts, [0, 10]);
  assert.deepStrictEqual(allocate([{ qty: 0.5, price: 1001 }, { qty: 0.5, price: 1001 }], 1001).amounts, [501, 500], "بدون id ← ترتیب ورودی");
  assert.deepStrictEqual(allocate([{ id: 1, qty: 0, price: 1000 }, { id: 2, qty: 3, price: 0 }], 0).amounts, [0, 0]);
  const P = (v) => { const d = parseDecimal(v); return d && [d.n.toString(), d.s]; };
  assert.deepStrictEqual(P("2.50"), ["250", 2]); assert.deepStrictEqual(P(0.1), ["1", 1]); assert.deepStrictEqual(P(1e-7), ["1", 7]);
  assert.deepStrictEqual(P(1e21), ["1" + "0".repeat(21), 0]); assert.deepStrictEqual(P("1234567890123456789.12"), ["123456789012345678912", 2]);
  assert.deepStrictEqual([P(-1), P("abc"), P(""), P(null), P(undefined), P(NaN), P("1.2.3")], [null, null, null, null, null, null, null]);
  // مقیاس بزرگ (۱۸ رقم قیمت × ۱۴ رقم تعداد) بدون از دست رفتن دقت
  const big = allocate([{ id: 1, qty: "99999999999999.99", price: "999999999999999999" }], "99999999999999989999999999999999");
  assert.strictEqual(big.mode, "legacy");
};

// ------------------------------------------------------------------ ۷) ثبت و ویرایش: مبلغ، اقساط و گزارش با هم می‌خوانند
const mkWriteConn = (state, settings) => ({
  async beginTransaction() {}, async commit() {}, async rollback() { state.rolledBack = true; }, release() {},
  async query(sql, p) {
    sql = norm(sql); state.log.push({ sql, p });
    if (/FROM form_settings/.test(sql)) return [[{ data: JSON.stringify(settings) }]];
    if (/^SELECT code FROM personnel/.test(sql)) return [[{ code: "10" }]];
    if (/^SELECT status FROM personnel/.test(sql)) return [[{ status: "شاغل" }]];
    if (/FROM products WHERE id/.test(sql)) return [[{ id: p[0], name: "کالا" + p[0], unit: "عدد", quantity: 1000, default_installments: 0 }]];
    if (/COUNT\(\*\) AS c FROM goods_orders/.test(sql)) return [[{ c: 0 }]];
    if (/COUNT\(\*\) AS k FROM goods_orders/.test(sql)) return [[{ k: 0 }]];
    if (/^INSERT INTO goods_orders /.test(sql)) { state.order = { id: 77, order_number: p[0], code: p[1], order_date: p[2], total: p[3], down_payment: p[4], installments: p[5], installment_amount: p[6], status: "active" }; return [{ insertId: 77 }]; }
    if (/^INSERT INTO goods_order_items /.test(sql)) { state.seq += 1; state.items.push({ id: state.seq, order_id: p[0], product_id: p[1], qty: p[4], unit_price: p[5], installments: p[6], installment_amount: p[7], last_installment_amount: p[8], down_share: p[9] }); return [{}]; }
    if (/^SELECT \* FROM goods_orders WHERE id = \? FOR UPDATE/.test(sql)) return [[state.order]];
    if (/^SELECT \* FROM goods_order_items WHERE order_id/.test(sql)) return [state.items.slice()];
    if (/^DELETE FROM goods_order_items/.test(sql)) { state.items = []; return [{}]; }
    if (/^UPDATE goods_orders SET order_date/.test(sql)) { Object.assign(state.order, { order_date: p[0], total: p[1], down_payment: p[2], installments: p[3], installment_amount: p[4] }); return [{}]; }
    return [[]];
  },
});
async function callOrder(state, settings, method, body, params) {
  const conn = mkWriteConn(state, settings);
  H.setPool({ async getConnection() { return conn; }, async query(s, p) { return conn.query(s, p); } });
  const before = H.routers.length;
  H.load("routes/extras.js");
  const r = H.routers.slice(before).find((x) => x.handlers[method]);
  const out = await H.run(r.handlers[method], { body, params: params || {} });
  assert.strictEqual(out.status, 200, JSON.stringify(out.body));
  return out;
}
// ردیف‌های گزارش از روی آنچه واقعاً در «دیتابیس» نوشته شد
const persistedRows = (state) => state.items.map((i) => ({ ...mk(state.order.id, i.id, "10", state.order.total, i.product_id, (i.product_id % 3) + 1, i.qty, i.unit_price), i_inst: i.installment_amount }));
const installIdentity = (state) => sum(state.items.map((i) => i.installment_amount * (i.installments - 1) + i.last_installment_amount)) + sum(state.items.map((i) => i.down_share));

exports["v143/(۷) ثبت و ویرایش: مبلغ سفارش، اقساط (جمع اقساط + پیش‌پرداخت = مبلغ) و هر دو گزارش با هم می‌خوانند؛ ثبت و ویرایش تغییر رفتاری ندارند"] = async () => {
  const settings = { roundGoodsInst: 1 };                                  // قسط بدون رند: اعداد قابل حساب دستی
  const state = { log: [], items: [], order: null, seq: 0 };
  // ثبت: ۰٫۵×۱۰۰۱ و ۰٫۵×۱۰۰۱ ؛ پیش‌پرداخت ۱۰۱ ؛ ۳ قسط
  let out = await callOrder(state, settings, "POST /orders", { code: "10", date: "1405/07/21", installments: 3, downPayment: 101, items: [{ productId: 5, qty: 0.5, unitPrice: 1001, installments: 3 }, { productId: 6, qty: 0.5, unitPrice: 1001, installments: 3 }] });
  assert.strictEqual(out.body.total, 1001, "منطق ثبت: گرد(مجموع تعداد×قیمت)");
  assert.strictEqual(state.order.total, 1001);
  assert.strictEqual(installIdentity(state), 1001, "جمع اقساط تک‌تک اقلام + سهم پیش‌پرداخت = مبلغ سفارش");
  assert.strictEqual(sum(state.items.map((i) => i.down_share)), 101);
  assert.strictEqual(grand(await report("agg", persistedRows(state))), 1001);
  assert.strictEqual(grand(await report("prod", persistedRows(state))), 1001);
  assert.deepStrictEqual(rowsAmounts(persistedRows(state)), [501, 500]);
  // ویرایش: دو قلم دیگر ۱٫۵×۳۳۳ و ۲٫۵×۳۳۳ ← ۴۹۹٫۵ + ۸۳۲٫۵ = ۱۳۳۲ ؛ پیش‌پرداخت ۳۳۲ ؛ ۲ قسط
  const oldItemsWritten = state.items.length;
  out = await callOrder(state, settings, "PUT /orders/:id", { date: "1405/07/22", installments: 2, downPayment: 332, items: [{ productId: 5, qty: 1.5, unitPrice: 333, installments: 2 }, { productId: 6, qty: 2.5, unitPrice: 333, installments: 2 }] }, { id: 77 });
  assert.strictEqual(oldItemsWritten, 2); assert.strictEqual(state.items.length, 2, "اقلام قبلی جایگزین شده‌اند، افزوده نشده‌اند");
  assert.strictEqual(out.body.total, 1332); assert.strictEqual(state.order.total, 1332);
  assert.strictEqual(installIdentity(state), 1332, "پس از ویرایش هم جمع اقساط + پیش‌پرداخت = مبلغ سفارش");
  assert.deepStrictEqual(rowsAmounts(persistedRows(state)), [500, 832], "تساوی ۰٫۵/۰٫۵ ← id کوچک‌تر");
  assert.strictEqual(grand(await report("agg", persistedRows(state))), 1332);
  assert.strictEqual(grand(await report("prod", persistedRows(state))), 1332);
  // ثبت و ویرایش هیچ‌گاه جمع را با roundGoods رند نمی‌کنند (فقط قسط): حتی با roundGoods=۱٬۰۰۰٬۰۰۰
  const s2 = { log: [], items: [], order: null, seq: 0 };
  out = await callOrder(s2, { roundGoods: 1000000, roundGoodsInst: 1000000 }, "POST /orders", { code: "10", date: "1405/07/21", installments: 2, downPayment: 0, items: [{ productId: 5, qty: 1, unitPrice: 1234567 }] });
  assert.strictEqual(out.body.total, 1234567);
  assert.strictEqual(grand(await report("prod", persistedRows(s2))), 1234567, "سفارش جدید: جمع گزارش = جمع ثبت‌شده");
  // نمونهٔ نویز اعشاری: هرچه ثبت شود، گزارش همان مبلغ ثبت‌شده را نشان می‌دهد (قدار ثبت برای ۱٫۱۵×۵۰ در بخش «پرسش‌های باز» گزارش آمده است)
  const s3 = { log: [], items: [], order: null, seq: 0 };
  await callOrder(s3, settings, "POST /orders", { code: "10", date: "1405/07/21", installments: 1, downPayment: 0, items: [{ productId: 5, qty: 1.15, unitPrice: 50 }] });
  assert.strictEqual(grand(await report("agg", persistedRows(s3))), s3.order.total);
  assert.strictEqual(grand(await report("prod", persistedRows(s3))), s3.order.total);
};

exports["v143/(۷) فقط‌خواندن: هیچ مسیر گزارش، INSERT/UPDATE/DELETE اجرا نمی‌کند و گزارش‌ها بدون o_total مثل قبل می‌مانند"] = async () => {
  const log = [];
  H.setPool({ async query(sql, p) { log.push(norm(sql)); return [dsRows()]; } });
  for (const mode of ["agg", "prod"]) await H.run(ordersHandler(), { query: { mode, status: "all", all: "1" } });
  assert.strictEqual(log.length, 2); assert.ok(log.every((s) => /^SELECT /.test(s) && !/\b(INSERT|UPDATE|DELETE|ALTER)\b/i.test(s)));
  assert.ok(log.every((s) => /o\.total AS o_total/.test(s) && /i\.id AS iid/.test(s) && /FROM goods_orders o JOIN goods_order_items i ON i\.order_id = o\.id/.test(s)));
};

// ------------------------------------------------------------------ کلاینت: کد واقعی goods.js در VM
function loadClient() {
  const els = { "#wk-goods": { innerHTML: "" } };
  const calls = { api: [], xlsx: [] };
  const ctx = vm.createContext({});
  ctx.window = ctx;
  ctx.document = { querySelector: (s) => els[s] || null, addEventListener() {} };
  for (const f of ["core/boot.js", "core/state.js", "core/util.js"]) vm.runInContext(read(f), ctx, { filename: f });
  vm.runInContext("app.wk={cart:[]}", ctx);
  vm.runInContext(read("core/person-picker.js"), ctx, { filename: "core/person-picker.js" });
  vm.runInContext(read("core/workspace.js").match(/const ST_ORD=.*\n/)[0], ctx);     // جدول وضعیت واقعی (در workspace.js)
  Object.assign(ctx, { enc: encodeURIComponent, showAlert() {}, api: async (m, u) => { calls.api.push([m, u]); return ctx.__resp; }, xlsxExport: async (...a) => { calls.xlsx.push(a); } });
  vm.runInContext(read("inventory/goods.js"), ctx, { filename: "inventory/goods.js" });
  return { ctx, calls };
}
const plain = (x) => JSON.parse(JSON.stringify(x));       // آرایه‌های VM prototype دیگری دارند

exports["v143/کلاینت: gdOrderAmounts با نسخهٔ سرور روی ۳۰۰۰ سفارش تصادفی (جدید، قدیمی، نویز، نامعتبر) دقیقاً یکی است"] = () => {
  const { ctx } = loadClient();
  const rnd = prng(99);
  let allocated = 0, legacy = 0;
  for (let k = 0; k < 3000; k++) {
    const items = genOrder(rnd).sort((a, b) => a.id - b.id), S100 = sum(items.map(raw100)), exact = Math.floor((S100 + 50) / 100);
    const mode = k % 6;
    const T = mode === 0 || mode === 1 ? exact : mode === 2 ? Math.ceil(exact / 1000000) * 1000000 : mode === 3 ? exact + 7 : mode === 4 ? (S100 % 100 === 50 ? Math.floor(S100 / 100) : exact) : null;
    const srvItems = items.map((it) => ({ id: it.id, qty: it.q100 % 7 === 0 ? dec2(it.q100).toFixed(2) : dec2(it.q100), price: it.price }));
    const srv = allocate(srvItems, T);
    const cli = plain(ctx.gdOrderAmounts(srvItems.map((it) => ({ qty: it.qty, unitPrice: it.price })), T));
    assert.deepStrictEqual(cli, srv.amounts, `k=${k} T=${T}`);
    srv.mode === "allocated" ? allocated++ : legacy++;
  }
  assert.ok(allocated >= 1400 && legacy >= 800, `allocated=${allocated} legacy=${legacy}`);       // هر دو شاخه به‌اندازهٔ کافی دیده شده‌اند
  assert.deepStrictEqual(plain(ctx.gdOrderAmounts([{ qty: 0.5, unitPrice: 1001 }, { qty: 0.5, unitPrice: 1001 }], 1001)), [501, 500]);
  assert.deepStrictEqual(plain(ctx.gdOrderAmounts([], 0)), []);
};

exports["v143/کلاینت (خروجی اکسل ریز اقلام): ستون «جمع ردیف» هر سفارش با جمع ثبت‌شده برابر است؛ سفارش قدیمیِ رندشده مثل قبل"] = async () => {
  const { ctx, calls } = loadClient();
  const it = (name, qty, unitPrice) => ({ productId: 1, code: "", groupName: "", deductionCode: "", name, unit: "عدد", qty, unitPrice });
  const order = (number, total, items) => ({ id: +number, number, code: "10", name: "علی رضایی", personStatus: "شاغل", date: "1405/07/21", total, downPayment: 0, installments: 1, installmentAmount: total, lastInstallmentAmount: total, status: "active", notes: "", items });
  ctx.__resp = {
    items: [
      order("1", 1001, [it("الف", 0.5, 1001), it("ب", 0.5, 1001)]),
      order("2", 4812, [it("الف", 0.5, 1001), it("ب", 0.25, 1001), it("ج", 1.33, 3001), it("د", 0.07, 999)]),
      order("3", 5000, [it("الف", 2, 1000), it("ب", 1, 3000)]),
      order("4", 2000000, [it("الف", 1, 1234567)]),                                  // قدیمیِ رندشده
    ], page: 1, pages: 1, total: 4,
  };
  await ctx.gdExport();
  assert.strictEqual(calls.xlsx.length, 1);
  const [fn, sheet, Hd, rows] = plain(calls.xlsx[0]);
  assert.ok(/^darkhast-kala-/.test(fn)); assert.strictEqual(sheet, "اقلام درخواست کالا");
  const col = Hd.indexOf("جمع ردیف"), numCol = Hd.indexOf("شمارهٔ درخواست");
  assert.ok(col > 0);
  const per = {};
  rows.forEach((r) => { (per[r[numCol]] = per[r[numCol]] || []).push(r[col]); });
  assert.deepStrictEqual(per, { 1: [501, 500], 2: [501, 250, 3991, 70], 3: [2000, 3000], 4: [1234567] });
  assert.strictEqual(sum(per[1]), 1001); assert.strictEqual(sum(per[2]), 4812); assert.strictEqual(sum(per[3]), 5000);
  assert.strictEqual(sum(per[4]), 1234567, "قدیمیِ رندشده: بدون افزودن اختلاف به قلم");
};

// ------------------------------------------------------------------ نسخه، کش و بسته
exports["v143/نسخه و کش: ?v=143 برای goods.js، قفل کش (با هش واقعی فایل) و بستهٔ npm هم‌خوان؛ فایل‌های دست‌نخورده نسخهٔ خود را نگه داشته‌اند"] = () => {
  const HTML = fs.readFileSync(path.join(ROOT, "client", "payslip-online.html"), "utf8");
  assert.match(HTML, /\.\/js\/inventory\/goods\.js\?v=143/);
  assert.match(HTML, /\.\/js\/ui\/shortcuts\.js\?v=142/, "shortcuts.js در v143 تغییر نکرده");
  const lock = JSON.parse(fs.readFileSync(path.join(__dirname, "client_cache_lock.json"), "utf8"));
  assert.strictEqual(lock.files["js/inventory/goods.js"].v, 143);
  assert.strictEqual(lock.files["js/ui/shortcuts.js"].v, 142);
  for (const f of ["js/inventory/goods.js", "js/ui/shortcuts.js"]) {
    assert.strictEqual(lock.files[f].sha256, crypto.createHash("sha256").update(fs.readFileSync(path.join(ROOT, "client", f), "utf8")).digest("hex").slice(0, 16), f);
  }
  assert.strictEqual(require(path.join(ROOT, "server", "package.json")).version, "155.0.0");   // v146: نسخهٔ بسته جلو رفت
  assert.strictEqual(require(path.join(ROOT, "server", "package-lock.json")).version, "155.0.0");   // v146: نسخهٔ بسته جلو رفت
};
