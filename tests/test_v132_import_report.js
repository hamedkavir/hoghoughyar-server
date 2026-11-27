// v132 (بند ۵۸ PLAN.md): نمایش ردیف‌های مبهم ورود کارگزینی در کلاینت — فقط گزارش؛ سرور، حالت merge و محافظ replace دست‌نخورده‌اند.
// کد واقعی core/api.js و personnel/personnel.js (importPersonnelHandler) در یک VM با DOM ساختگی اجرا می‌شود
// و پاسخ‌ها یا از «هندلر واقعی» POST /api/personnel/import (با دیتابیس ساختگی) می‌آیند یا — برای آزمون XSS و خطاها — پاسخ ساختگی‌اند.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const H = require("./helpers");

const JS = path.join(__dirname, "..", "client", "js");
const read = (rel) => fs.readFileSync(path.join(JS, rel), "utf8");
const handlerOf = (file, key) => { const before = H.routers.length; H.load(file); return H.routers.slice(before).find((x) => x.handlers[key]).handlers[key]; };
const ADMIN = { isAdmin: true, permissions: [] };
const N1 = "1234567891", N2 = "9876543210";
const P = (code, nid) => ({ code, national_id: nid });
const fa = (n) => n.toLocaleString("fa-IR");

// دیتابیس ساختگی (مثل test_personnel_import_replace.js)
function mkDb(personnel) {
  const log = [];
  const q = async (sql, p) => {
    sql = String(sql).replace(/\s+/g, " ").trim(); log.push(sql);
    if (/^SELECT code, national_id FROM personnel WHERE/.test(sql)) {
      const byNid = /national_id IN/.test(sql), nids = byNid ? p[0] : [], codes = byNid ? p[1] : p[0];
      return [personnel.filter((r) => nids.includes(r.national_id) || codes.includes(r.code))];
    }
    if (/^(INSERT|UPDATE|DELETE)/.test(sql)) return [{ affectedRows: 1 }];
    return [[]];
  };
  const conn = { query: q, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {} };
  return { log, writes: () => log.filter((s) => /^(INSERT|UPDATE|DELETE)/.test(s)), pool: { query: q, getConnection: async () => conn } };
}
const twoWithN1 = () => [P("11110001", N1), P("55550005", N1)];   // N1 مال دو فرد است ← duplicate_nid

// کلاینت واقعی در VM: فایل‌های واقعی + DOM ساختگی؛ fetchImpl(url, body) → { status, body } یا { status, raw: true } (پاسخ غیر JSON)
function mkClient({ fetchImpl, rows }) {
  const els = new Map(), bodies = [];
  const mkEl = () => ({ innerHTML: "", textContent: "", value: "", hidden: false, scrollTop: 0, classList: { add() {}, remove() {} }, addEventListener() {}, click() {}, querySelector: () => null, appendChild: (x) => x });
  const document = { querySelector: (s) => { if (!els.has(s)) els.set(s, mkEl()); return els.get(s); }, createElement: () => mkEl(), body: { appendChild: (x) => x } };
  const ctx = vm.createContext({});
  ctx.window = ctx; ctx.document = document; ctx.__rows = rows; ctx.setTimeout = setTimeout; ctx.clearTimeout = clearTimeout;
  ctx.fetch = async (url, opts) => {
    const body = opts && opts.body ? JSON.parse(opts.body) : undefined;
    bodies.push({ url, method: opts && opts.method, body });
    const r = await fetchImpl(url, body);
    return { ok: r.status < 400, status: r.status, json: async () => { if (r.raw) throw new Error("not json"); return JSON.parse(JSON.stringify(r.body)); } };
  };
  vm.runInContext(`
    const META={},RET_META={},PERSONNEL_META={},LOAN_META={};
    var __cap={alerts:[],logins:0};
    function showAlert(m){__cap.alerts.push(String(m))}
    function showLogin(){__cap.logins++}
    async function pwDlg(){}
    function authToken(){return ""}
    function wireDrop(){}
    async function checkFilePeriod(){return true}
    function personnelHeaderRowIndex(){return 0}
    function analyzePersonnel(){return {code:0,firstName:1,lastName:2,nationalId:3}}
    async function refreshPersonnelList(){}
    async function refreshDashboard(){}
    async function exportUploadReport(){}
    async function readWorkbookRows(){return globalThis.__rows}
  `, ctx);
  for (const f of ["core/boot.js", "core/util.js", "core/state.js", "core/api.js", "personnel/personnel.js"]) vm.runInContext(read(f), ctx, { filename: f });
  return {
    ctx, bodies,
    meta: () => els.get("#personnelMeta").innerHTML,
    alerts: () => Array.from(ctx.__cap.alerts),   // آرایهٔ همین realm تا deepStrictEqual کار کند
    logins: () => ctx.__cap.logins,
    run: () => vm.runInContext("importPersonnelHandler", ctx)({ name: "kargozini.xlsx" }),
    apiCall: (...a) => vm.runInContext("apiCall", ctx)(...a),
  };
}
const HEADER = ["کد پرسنلی", "نام", "نام خانوادگی", "کد ملی"];
const row = (code, nid, fn = "الف", ln = "ب") => [code, fn, ln, nid];

// کلاینت متصل به هندلر واقعی سرور؛ forceReplace فقط برای آزمون مسیر ۴۰۹ است (UI فعلی همیشه merge می‌فرستد)
function mkRealClient(personnel, dataRows, { forceReplace = false } = {}) {
  const db = mkDb(personnel); H.setPool(db.pool);
  const post = handlerOf("routes/personnel.js", "POST /import");
  const client = mkClient({
    rows: [HEADER, ...dataRows],
    fetchImpl: async (url, body) => { assert.strictEqual(url, "/api/personnel/import"); const r = await H.run(post, { user: ADMIN, body: forceReplace ? { ...body, mode: "replace" } : body }); return { status: r.status, body: r.body }; },
  });
  return Object.assign(client, { db });
}

// ابزار XSS: هر «<» در خروجی باید آغاز یکی از تگ‌های مجاز ساخته‌شده توسط خود کد باشد، بدون ویژگی غیرمجاز
const ALLOWED_TAG = /^<\/?(b|br|bdi|div|ul|li|summary|details)(?: class="[a-z0-9 -]+")?(?: open)?>$/;
const assertOnlyAllowedTags = (html) => {
  for (const t of html.match(/<[^>]*>/g) || []) assert.ok(ALLOWED_TAG.test(t), "تگ غیرمجاز در خروجی: " + t);
  assert.strictEqual((html.match(/</g) || []).length, (html.match(/<[^>]*>/g) || []).length, "« < » خام در متن");
};
const decode = (s) => s.replace(/&(#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (m, e) => {
  const k = e.toLowerCase();
  if (k[0] === "#") return String.fromCodePoint(k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
  return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[k];
});
const textOf = (html) => decode(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ");

// ---------- (a)+(b) merge با یک یا چند ردیف skipped ----------
exports["v132/merge با یک ردیف مبهم: تعداد، علت (پیام سرور)، کد و کد ملی نمایش داده می‌شود؛ درخواست همچنان merge است"] = async () => {
  const c = mkRealClient(twoWithN1(), [row("11110009", N2), row("1234567", N1, "علی", "احمدی")]);
  await c.run();
  assert.ok(c.bodies.length === 1 && c.bodies.every((b) => b.body.mode === "merge"), "حالت merge نباید عوض شود");
  const m = c.meta(), t = textOf(m);
  assertOnlyAllowedTags(m);
  assert.ok(t.includes(`${fa(1)} ردیف`) && t.includes("ردیف مبهم"), t);
  assert.ok(t.includes("چند فرد در پرسنل با همین کد ملی هستند"), "پیام علت از سرور");
  assert.ok(t.includes("1234567") && t.includes(N1), "کد و کد ملی ردیف");
  assert.ok(c.alerts()[0].includes("هشدار") && c.alerts()[0].includes(fa(1)), c.alerts()[0]);
  assert.ok(c.db.writes().length > 0 && !c.db.writes().some((s) => /^DELETE/.test(s)), "رفتار سرور: ردیف سالم نوشته می‌شود، حذفی نیست");
};

exports["v132/merge با چند ردیف مبهم و علت‌های متفاوت: شمار هر علت جدا و جزئیات همهٔ ردیف‌ها نمایش داده می‌شود"] = async () => {
  const c = mkRealClient(twoWithN1(), [row("11110009", N2), row("1234567", N1), row("7654321", "5599865691"), row("7654321", "1111111111")]);
  await c.run();
  const m = c.meta(), t = textOf(m);
  assertOnlyAllowedTags(m);
  assert.ok(t.includes(`${fa(3)} ردیف`), "جمع");
  // دو علت: یک duplicate_nid و دو same_code_different_nid
  assert.ok(new RegExp("چند فرد در پرسنل با همین کد ملی هستند[^:]*: " + fa(1) + " ردیف").test(t), t);
  assert.ok(new RegExp("چند ردیف با همین کد نامعتبر ولی کد ملی متفاوت[^:]*: " + fa(2) + " ردیف").test(t), t);
  for (const x of ["1234567", N1, "7654321", "5599865691", "1111111111"]) assert.ok(t.includes(x), x);
  assert.strictEqual((m.match(/<li>کد در فایل:/g) || []).length, 3, "یک li برای هر ردیف");
  assert.ok(!/شمارهٔ ردیف|شماره ردیف|اکسل|نامزد|candidate/i.test(t), "اطلاعاتی که سرور برنمی‌گرداند نباید ساخته شود");
};

exports["v132/merge: ردیف مبهم در چند دستهٔ ۵۰۰تایی هم جمع می‌شود"] = async () => {
  const people = Array.from({ length: 600 }, (_, i) => row(String(10000000 + i), "")); // ۶۰۰ ردیف استاندارد
  people.unshift(row("1234567", N1));      // دستهٔ اول
  people.push(row("7654321", "5599865691"), row("7654321", "1111111111"));   // دستهٔ دوم
  const c = mkRealClient(twoWithN1(), people);
  await c.run();
  assert.strictEqual(c.bodies.length, 2, "دو دسته");
  const t = textOf(c.meta());
  assert.ok(t.includes(`${fa(3)} ردیف`), t);
  assert.ok(t.includes("1234567") && t.includes("5599865691") && t.includes("1111111111"));
};

// ---------- (c) کدهای عادیِ بدون تطبیق جدا می‌مانند ----------
exports["v132/کد عادیِ بدون تطبیق: مبهم حساب نمی‌شود، جدا گزارش می‌شود و بدون ردیف مبهم هشدار مبهم نیست"] = async () => {
  const c = mkRealClient([], [row("11110009", N2), row("999", "5555555555")]);   // کد ۳ رقمی، بدون هم‌کدملی و بدون ابهام
  await c.run();
  const m = c.meta(), t = textOf(m);
  assertOnlyAllowedTags(m);
  assert.ok(t.includes("بدون تطبیق") && t.includes("مبهم نیست") && t.includes("999"), t);
  assert.ok(!t.includes("ردیف مبهم، وارد نشد") && !/هشدار/.test(c.alerts()[0]), "ردیف عادی نباید مبهم برچسب بخورد");
  assert.ok(!m.includes("<li>کد در فایل:"), "جدول جزئیات مبهم نیست");
  assert.ok(c.alerts()[0].includes("بدون تطبیق"));
  assert.strictEqual(c.bodies[0].body.mode, "merge");
  assert.ok(c.db.writes().filter((s) => /^INSERT INTO personnel/.test(s)).length >= 1, "رفتار ورود تغییر نکرده");
};

exports["v132/ترکیب مبهم و عادی در یک فایل: دو بخش جدا؛ بدون badCodes هیچ بخشی نمایش داده نمی‌شود"] = async () => {
  const c = mkRealClient(twoWithN1(), [row("1234567", N1), row("999", "5555555555")]);
  await c.run();
  const t = textOf(c.meta());
  assert.ok(t.includes(`${fa(1)} ردیف`) && t.includes("ردیف مبهم"), t);
  assert.ok(t.includes("بدون تطبیق (مبهم نیست)") && t.includes(`${fa(1)} مورد`), t);
  const clean = mkRealClient([], [row("11110009", N2)]);
  await clean.run();
  assert.ok(!/مبهم|بدون تطبیق/.test(textOf(clean.meta())), "فایل سالم: بدون گزارش اضافه");
  assert.ok(!/هشدار/.test(clean.alerts()[0]));
};

// ---------- (d) ۴۰۹ ambiguous_rows ----------
exports["v132/apiCall: بدنهٔ پاسخ خطا روی err.data می‌ماند (۴۰۹ ambiguous_rows از هندلر واقعی سرور)"] = async () => {
  const db = mkDb(twoWithN1()); H.setPool(db.pool);
  const post = handlerOf("routes/personnel.js", "POST /import");
  const c = mkClient({ rows: [], fetchImpl: async (u, body) => { const r = await H.run(post, { user: ADMIN, body }); return { status: r.status, body: r.body }; } });
  let err;
  try { await c.apiCall("POST", "/api/personnel/import", { mode: "replace", people: [{ code: "1234567", firstName: "علی", lastName: "احمدی", nationalId: N1 }] }); } catch (e) { err = e; }
  assert.ok(err, "باید خطا بدهد");
  assert.strictEqual(err.status, 409); assert.strictEqual(err.code, "ambiguous_rows");
  assert.match(err.message, /هیچ پرسنلی حذف یا تغییر نکرد/);
  assert.strictEqual(err.data.error, "ambiguous_rows");
  assert.strictEqual(err.data.ambiguousCount, 1);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(err.data.reasons)), { duplicate_nid: 1 });
  assert.deepStrictEqual(err.data.ambiguous.map((x) => [x.code, x.nid, x.reason]), [["1234567", N1, "duplicate_nid"]]);
  assert.deepStrictEqual(db.writes(), []);
};

exports["v132/۴۰۹ ambiguous_rows در UI: پیام سرور، تعداد، علت‌ها، جزئیات و توقف replace بدون تغییر/حذف نمایش داده می‌شود"] = async () => {
  const c = mkRealClient(twoWithN1(), [row("11110009", N2), row("1234567", N1), row("7654321", "5599865691"), row("7654321", "1111111111")], { forceReplace: true });
  await c.run();
  const m = c.meta(), t = textOf(m);
  assertOnlyAllowedTags(m);
  assert.ok(t.includes("جایگزینی") && t.includes("متوقف شد") && t.includes("هیچ پرسنلی تغییر نکرد و حذف نشد"), t);
  assert.ok(t.includes("ورود در حالت «جایگزینی» انجام نشد") && t.includes("3 ردیف مبهم"), "پیام سرور حفظ می‌شود: " + t);
  assert.ok(t.includes(`ردیف مبهم: ${fa(3)}`), t);
  assert.ok(new RegExp("چند فرد در پرسنل با همین کد ملی هستند[^:]*: " + fa(1) + " ردیف").test(t) && new RegExp("چند ردیف با همین کد نامعتبر ولی کد ملی متفاوت[^:]*: " + fa(2) + " ردیف").test(t), t);
  for (const x of ["1234567", N1, "7654321", "5599865691", "1111111111"]) assert.ok(t.includes(x), x);
  const a = c.alerts();
  assert.strictEqual(a.length, 1);
  assert.ok(a[0].includes("هیچ پرسنلی تغییر نکرد و حذف نشد") && a[0].includes("ردیف مبهم: " + fa(3)) && !a[0].startsWith("خطا در وارد کردن"), a[0]);
  assert.deepStrictEqual(c.db.writes(), [], "سرور هیچ نوشتنی نکرده است");
};

// ---------- (e) خطاهای دیگر: رفتار قبلی ----------
exports["v132/خطاهای معمول: message/status/code مثل قبل (data فقط افزوده شده)؛ ورود دوباره (۴۰۱) و پاسخ غیر JSON"] = async () => {
  const cases = [
    [{ status: 500, body: { error: "srv", message: "boom" } }, "boom", 500, "srv"],
    [{ status: 404, body: { error: "not_found" } }, "خطای سرور (کد 404)", 404, "not_found"],
    [{ status: 502, raw: true }, "خطای سرور (کد 502)", 502, ""],
    [{ status: 409, body: { error: "duplicate", message: "کد تکراری" } }, "کد تکراری", 409, "duplicate"],
  ];
  for (const [resp, msg, status, code] of cases) {
    const c = mkClient({ rows: [], fetchImpl: async () => resp });
    let err; try { await c.apiCall("GET", "/api/x"); } catch (e) { err = e; }
    assert.ok(err && err.message === msg && err.status === status && err.code === code, JSON.stringify([err && err.message, err && err.status, err && err.code]));
    assert.deepStrictEqual(err.data === null ? null : JSON.parse(JSON.stringify(err.data)), resp.raw ? null : resp.body);
  }
  const c = mkClient({ rows: [], fetchImpl: async () => ({ status: 401, body: { error: "login_required", message: "وارد شوید" } }) });
  let err; try { await c.apiCall("GET", "/api/x"); } catch (e) { err = e; }
  assert.strictEqual(c.logins(), 1, "پنجرهٔ ورود مثل قبل باز می‌شود"); assert.strictEqual(err.status, 401);
  const ok = mkClient({ rows: [], fetchImpl: async () => ({ status: 200, body: { ok: true, n: 3 } }) });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(await ok.apiCall("GET", "/api/x"))), { ok: true, n: 3 });
};

exports["v132/ورود کارگزینی با خطاهای دیگر: پیام عمومی قبلی؛ ۴۰۹ با کد دیگر یا بدون بدنهٔ JSON ← نمایش اختصاصی ندارد"] = async () => {
  for (const resp of [{ status: 500, body: { error: "srv", message: "boom" } }, { status: 409, body: { error: "duplicate", message: "تکراری", ambiguous: [{ code: "1" }], ambiguousCount: 1 } }, { status: 409, raw: true }, { status: 403, body: { error: "forbidden", message: "اجازه ندارید" } }]) {
    const c = mkClient({ rows: [HEADER, row("11110009", N2)], fetchImpl: async () => resp });
    await c.run();
    const want = resp.raw ? "خطای سرور (کد 409)" : resp.body.message;
    assert.deepStrictEqual(c.alerts(), ["خطا در وارد کردن فایل کارگزینی: " + want]);
    assert.ok(!/جایگزینی|ردیف مبهم/.test(c.alerts()[0]));
    assert.strictEqual(c.ctx.document.querySelector("#personnelMeta").innerHTML, "", "بخش نتیجه دست‌نخورده");
  }
};

// ---------- (f) XSS ----------
const EVIL = "<img src=x onerror=alert(1)>", EVIL2 = "\"><script>alert(2)</script>", EVIL3 = "'&amp;<svg onload=alert(3)>";

exports["v132/XSS (merge): کد، کد ملی، علت و پیام مخرب فقط به‌صورت متن نمایش داده می‌شوند"] = async () => {
  const body = { ok: true, inserted: 0, updated: 0, badCodes: [
    { code: EVIL, nid: EVIL2, skipped: true, reason: EVIL3, message: EVIL3 + " پیام" },
    { code: EVIL2, nid: "1", skipped: true, reason: "__proto__", message: EVIL },
    { code: EVIL3, nid: EVIL },
  ] };
  const c = mkClient({ rows: [HEADER, row("11110009", N2)], fetchImpl: async () => ({ status: 200, body }) });
  await c.run();
  const m = c.meta();
  assertOnlyAllowedTags(m);
  const t = textOf(m);
  for (const x of [EVIL, EVIL2, EVIL3]) assert.ok(t.includes(x), "مقدار باید عیناً به‌صورت متن دیده شود: " + x);
  assert.ok(!/<img|<script|<svg/i.test(m), "هیچ تگ تزریق‌شده‌ای نیست");
  assert.ok(t.includes(`${fa(2)} ردیف`), "کلید «__proto__» مشکلی نمی‌سازد");
};

exports["v132/XSS (۴۰۹): پیام، علت‌ها، شمار و ردیف‌های مخرب فقط متن‌اند؛ مقدار غیرعددی ← «—»"] = async () => {
  const raw = JSON.stringify({ error: "ambiguous_rows", message: EVIL, ambiguousCount: "<b>x</b>", ambiguous: [{ code: EVIL, nid: EVIL2, reason: "r1", message: EVIL }, { code: EVIL3, nid: "2", reason: EVIL3 }, null, 5] })
    .replace('"ambiguous":', '"reasons":{"__proto__":1,' + JSON.stringify(EVIL3) + ':"<i>2</i>"},"ambiguous":');
  const c = mkClient({ rows: [HEADER, row("11110009", N2)], fetchImpl: async () => ({ status: 409, body: JSON.parse(raw) }) });
  await c.run();
  const m = c.meta();
  assertOnlyAllowedTags(m);
  const t = textOf(m);
  for (const x of [EVIL, EVIL2, EVIL3]) assert.ok(t.includes(x), x);
  assert.ok(t.includes("ردیف مبهم: —"), "ambiguousCount غیرعددی");
  assert.ok(!/<img|<script|<svg|<i>/i.test(m));
  assert.ok(t.includes("__proto__"), "کلید __proto__ در reasons مشکلی نمی‌سازد و به‌صورت متن دیده می‌شود");
  assert.strictEqual((m.match(/<li>کد در فایل:/g) || []).length, 2, "ردیف‌های null/غیرآبجکت نادیده گرفته می‌شوند");
  assert.ok(c.alerts()[0].includes(EVIL), "showAlert از textContent استفاده می‌کند (پیام خام امن است)");
};
