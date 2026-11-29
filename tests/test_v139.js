// v139: نامه‌های همهٔ افراد (GET /api/services)، مجوزهای تازه (vefagh، set_look، set_keys)، مهاجرت یک‌بارهٔ مجوز کاربران،
// ظاهر صفحه‌ها برای داشبورد و بقیهٔ صفحه‌ها، و دکمهٔ تغییر سریع ظاهر — فقط با دیتابیس ساختگی و خواندن متن فایل‌ها
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const H = require("./helpers");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ---------- GET /api/services ----------
const servicesHandler = () => {
  const before = H.routers.length;
  H.load("routes/services.js");
  const r = H.routers.slice(before).find((x) => x.handlers["GET /by-person/:code"]);
  assert.ok(r && r.handlers["GET /"], "مسیر GET / برای نامه‌های همهٔ افراد باید باشد");
  return r.handlers["GET /"];
};
const row = (o) => Object.assign({ id: 1, letter_number: 12, request_date: "1405/08/10", request_time: "10:00", institution_id: 3, inst_name: "موسسه", code: "55", first_name: "الف", last_name: "ب", national_id: "123", mobile: "0912", person_status: "شاغل", amount: 0, created_by: "u" }, o);
const mkPool = (rows, total) => {
  const log = [];
  H.setPool({ async query(sql, p) { sql = String(sql).replace(/\s+/g, " ").trim(); log.push({ sql, p }); return /COUNT\(\*\)/.test(sql) ? [[{ c: total }]] : [rows]; } });
  return log;
};

exports["v139/نامه‌های همهٔ افراد: بدون فیلتر، صفحه‌بندی و نگاشت فیلدها (شمارهٔ نامه نزولی)"] = async () => {
  const log = mkPool([row()], 1);
  const r = await H.run(servicesHandler(), { query: {} });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.items.length, 1);
  assert.strictEqual(r.body.items[0].letterNumber, 12);
  assert.strictEqual(r.body.items[0].personStatus, "شاغل");
  assert.strictEqual(r.body.total, 1);
  assert.ok(/ORDER BY s\.letter_number DESC/.test(log[1].sql));
  assert.ok(!/ WHERE /.test(log[0].sql), "بدون فیلتر شرطی نباید باشد");
};
exports["v139/نامه‌های همهٔ افراد: فیلتر تاریخ، موسسه و جست‌وجو؛ شمارهٔ نامه فقط برای عدد"] = async () => {
  const log = mkPool([], 0);
  const r = await H.run(servicesHandler(), { query: { from: "1405/01/01", to: "1405/12/29", institutionId: "3", q: "۱۲" } });
  assert.strictEqual(r.status, 200);
  const c = log[0];
  assert.ok(/s\.request_date >= \?/.test(c.sql) && /s\.request_date <= \?/.test(c.sql) && /s\.institution_id = \?/.test(c.sql) && /s\.letter_number = \?/.test(c.sql));
  assert.ok(c.p.includes("1405/01/01") && c.p.includes("1405/12/29") && c.p.includes(3) && c.p.includes(12));
  const log2 = mkPool([], 0);
  await H.run(servicesHandler(), { query: { q: "علی" } });
  assert.ok(!/s\.letter_number = \?/.test(log2[0].sql), "جست‌وجوی متنی نباید شمارهٔ نامه را مقایسه کند");
};
exports["v139/نامه‌های همهٔ افراد: تاریخ نامعتبر ← ۴۰۰ و بدون پرس‌وجو"] = async () => {
  const log = mkPool([], 0);
  const r = await H.run(servicesHandler(), { query: { from: "1405-01-01" } });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(log.length, 0);
};

// ---------- مجوزها ----------
exports["v139/مجوزهای تازه در PERMS و جدول مسیرها: وام وفاق جدا از «ثبت وام»؛ vefagh در فهرست خواندن فرد"] = () => {
  H.setPool({ async query() { return [[]]; } });
  const { PERMS } = H.load("auth.js");
  for (const k of ["vefagh", "set_look", "set_keys"]) assert.ok(PERMS.includes(k), k);
  const RT = H.load("routeTable.js");
  const v = RT.ROUTES.find((r) => r.path === "/api/vefagh");
  assert.deepStrictEqual(v.read, ["vefagh"]);
  assert.deepStrictEqual(v.write, ["vefagh"]);
  assert.ok(RT.PERSON_READ.includes("vefagh"));
  assert.ok(!RT.PERSON_READ.includes("set_look"));
};
exports["v139/کلاینت: PERM_LIST با PERMS سرور یکی است؛ صفحهٔ وفاق مجوز vefagh؛ کارت‌های ظاهر/کلید زیر مجوز خودشان"] = () => {
  H.setPool({ async query() { return [[]]; } });
  const { PERMS } = H.load("auth.js");
  const js = read("client/js/auth/permissions.js");
  const listKeys = [...js.slice(js.indexOf("PERM_LIST"), js.indexOf("PAGE_PERM")).matchAll(/\["([a-z_]+)","/g)].map((m) => m[1]);
  assert.deepStrictEqual([...listKeys].sort(), [...PERMS].filter((k) => k !== "users").sort(), "هر مجوز سرور (جز users) در دیالوگ کاربران هست و برعکس");
  assert.ok(/vefagh:"vefagh"/.test(js));
  assert.ok(/\["lookCard","set_look"\]/.test(js) && /\["keysCard","set_keys"\]/.test(js));
};

// ---------- مهاجرت یک‌بارهٔ مجوز ----------
const mkUsers = (users) => {
  const flags = new Set(), updates = [];
  return {
    flags, updates,
    pool: { async query(sql, p) {
      sql = String(sql).replace(/\s+/g, " ").trim();
      if (/^SELECT v FROM app_flags/.test(sql)) return [flags.has(p ? p[0] : "perms_v139") ? [{ v: "done" }] : []];
      if (/^SELECT id, permissions FROM users/.test(sql)) return [users.filter((u) => !u.is_admin)];
      if (/^UPDATE users SET permissions/.test(sql)) { updates.push({ id: p[1], perms: JSON.parse(p[0]) }); return [{}]; }
      if (/^INSERT INTO app_flags/.test(sql)) { flags.add("perms_v139"); return [{}]; }
      throw new Error("SQL ناشناخته: " + sql);
    } },
  };
};
exports["v139/مهاجرت مجوز: «ثبت وام» ← vefagh؛ set_* بدون settings ← set_look و set_keys؛ بقیه دست‌نخورده؛ فقط یک‌بار"] = async () => {
  const users = [
    { id: 1, is_admin: 0, permissions: JSON.stringify(["loanform", "advance"]) },
    { id: 2, is_admin: 0, permissions: JSON.stringify(["set_conn"]) },
    { id: 3, is_admin: 0, permissions: JSON.stringify(["settings", "set_slip"]) },
    { id: 4, is_admin: 0, permissions: JSON.stringify(["goods"]) },
    { id: 5, is_admin: 0, permissions: JSON.stringify(["loanform", "vefagh"]) },
    { id: 6, is_admin: 0, permissions: "نامعتبر" },
  ];
  const m = mkUsers(users);
  H.setPool(m.pool);
  const E = H.load("ensureTables.js");
  await E.grantNewPermsOnce(m.pool);
  const by = Object.fromEntries(m.updates.map((u) => [u.id, u.perms]));
  assert.deepStrictEqual(by[1], ["loanform", "advance", "vefagh"]);
  assert.deepStrictEqual(by[2], ["set_conn", "set_look", "set_keys"]);
  assert.strictEqual(by[3], undefined, "کاربر دارای settings همه‌چیز را از قبل می‌بیند");
  assert.strictEqual(by[4], undefined);
  assert.strictEqual(by[5], undefined, "vefagh تکراری اضافه نمی‌شود");
  assert.strictEqual(by[6], undefined, "JSON نامعتبر رد می‌شود نه خطا");
  const n = m.updates.length;
  await E.grantNewPermsOnce(m.pool);
  assert.strictEqual(m.updates.length, n, "اجرای دوم هیچ تغییری نمی‌دهد (پرچم perms_v139)");
};

// ---------- ظاهر صفحه‌ها ----------
exports["v139/ظاهر صفحه‌ها: فهرست صفحه‌های کلاینت (WKL_PAGES) با کلیدهای مجاز سرور (WK_PAGE_KEYS) برابر است"] = () => {
  const nav = read("client/js/ui/nav.js"), srv = read("server/routes/formSettings.js");
  const list = (src, name) => [...src.slice(src.indexOf(name), src.indexOf("];", src.indexOf(name))).matchAll(/"([a-z]+)"/g)].map((m) => m[1]).filter((k) => k !== "use");
  const c = list(nav, "const WKL_PAGES").sort(), s = list(srv, "const WK_PAGE_KEYS").sort();
  assert.deepStrictEqual(c, s);
  for (const k of ["dashboard", "vefagh", "loans", "reports"]) assert.ok(c.includes(k), k);
  assert.ok(/const WKL_DEEP=\["dashboard"\]/.test(nav));
  const html = read("client/payslip-online.html");
  for (const pg of c) assert.ok(html.includes(`id="wk-${pg}"`) || html.includes(`id="page-${pg}"`), "ریشهٔ صفحه: " + pg);
};
exports["v139/ظاهر صفحه‌ها: کارت تنظیمات برای همهٔ صفحه‌ها و فقط مدیر؛ فهرست همان صفحه‌ها"] = () => {
  const html = read("client/payslip-online.html"), adm = read("client/js/settings/admin-tools.js"), perm = read("client/js/auth/permissions.js");
  assert.ok(/id="wlCard"/.test(html) && /id="wlBody"/.test(html));
  assert.ok(/\["plCard","wlCard"\]/.test(perm) && /isAdmin/.test(perm.slice(perm.indexOf('["plCard","wlCard"]'))));
  const wl = [...adm.slice(adm.indexOf("const WL_LIST"), adm.indexOf("];", adm.indexOf("const WL_LIST"))).matchAll(/\["([a-z]+)","/g)].map((m) => m[1]).sort();
  const nav = read("client/js/ui/nav.js");
  const wkl = [...nav.slice(nav.indexOf("const WKL_PAGES"), nav.indexOf("];", nav.indexOf("const WKL_PAGES"))).matchAll(/"([a-z]+)"/g)].map((m) => m[1]).sort();
  assert.deepStrictEqual(wl, wkl);
};

// ---------- نامه‌های همهٔ افراد در کلاینت / دکمهٔ ظاهر ----------
exports["v139/کلاینت: تب «نامه‌های همهٔ افراد»، جست‌وجوی بدون Enter، چاپ از روی ردیف، خروجی اکسل"] = () => {
  const sv = read("client/js/modules/services.js"), pp = read("client/js/core/person-picker.js"), cb = read("client/js/modules/cheques-banks.js"), adv = read("client/js/loans/advances.js");
  assert.ok(/services:\["ثبت درخواست نامه","نامه‌های همهٔ افراد"\]/.test(pp));
  assert.ok(/wkTab\("services"\)==="rep"/.test(sv) && /async function svAllLoad/.test(sv) && /function svExport|async function svExport/.test(sv));
  assert.ok(/printService\(x,svRowPerson\(x\)\)/.test(sv));
  assert.ok(/id==="sa-q"/.test(cb) && /id==="sa-inst"/.test(cb));
  assert.ok(/sa:\(\)=>app\.wk\.sall/.test(adv) && /sa:\(\)=>svAllLoad\(\)/.test(adv));
};
exports["v139/دکمهٔ تغییر سریع ظاهر: در هدر، فقط با set_look، با کلید همان تنظیمات؛ بسته‌شدن با Escape"] = () => {
  const html = read("client/payslip-online.html"), ap = read("client/js/ui/appearance.js"), ss = read("client/js/auth/session.js");
  assert.ok(/id="quickLookBtn"/.test(html) && /id="quickLookPop"/.test(html) && /id="quickLookWrap" hidden/.test(html));
  assert.ok(/canSet\("set_look"\)/.test(ap) && /quickLookSync\(\)/.test(ss));
  assert.ok(/e\.key==="Escape"&&qlOpen\(\)/.test(ap));
  assert.ok(/lookChange\(\{accent:acc\}\)/.test(ap), "همان lookChange/psAppearance را به‌کار می‌برد");
};

exports["v139/رگرسیون: کارت ظاهر صفحه‌ها فقط توابع تعریف‌شده را صدا می‌زند (wlDraw، نه wklDraw)"] = () => {
  const adm = read("client/js/settings/admin-tools.js");
  assert.ok(/function wlDraw\(/.test(adm));
  assert.ok(!/\bwklDraw\b/.test(adm), "wklDraw تعریف نشده است");
  assert.ok(/delete wklState\.draft\[pg\];wlDraw\(\)/.test(adm), "بازنشانی باید جدول وضعیت را با wlDraw تازه کند");
};
