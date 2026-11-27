// باطل شدن نمایهٔ حافظه‌ای جست‌وجوی پرسنل (server/personnelIndex.js) — نسخهٔ ۱۲۱، بند ۴۲ PLAN.md
// پیش از ۱۲۱ هر درخواست غیر GET (ورود کاربر، تکه‌های بارگذاری بیمه، تنظیمات، درخواست کالا، ...) نمایه را باطل می‌کرد
// و جست‌وجوی بعدی کل جدول personnel را دوباره می‌خواند. حالا فقط مسیرهایی که personnel/deceased را می‌نویسند.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const H = require("./helpers");

const PI = () => require(path.join(H.SRV, "personnelIndex.js"));

exports["نمایهٔ پرسنل/affectsIndex: نوشتن روی پرسنل، فیش، مساعده، درگذشتگان، پشتیبان و ... باطل می‌کند؛ خواندن و مسیرهای نامرتبط نه"] = async () => {
  const { affectsIndex } = PI();
  const yes = [["POST", "/api/personnel"], ["PUT", "/api/personnel/12"], ["DELETE", "/api/personnel/12"], ["POST", "/api/personnel/import"],
    ["POST", "/api/periods/3/people"], ["DELETE", "/api/periods/3"], ["PUT", "/api/periods/3"], ["PATCH", "/api/advances/4"], ["POST", "/api/advances"],
    ["POST", "/api/deceased"], ["DELETE", "/api/deceased/2"], ["POST", "/api/loan-queue/cancel-membership"], ["DELETE", "/api/capital-increase/1"],
    ["PUT", "/api/mehr-loans/9"], ["POST", "/api/backup/restore/x.sql.gz"], ["POST", "/api/admin/clear"],
    ["POST", "/API/Personnel"], ["post", "/api/personnel/"], ["POST", "/api/personnel?x=1"], [undefined, "/api/personnel"], ["PROPFIND", "/api/personnel"]];   // متد نامعلوم ← محتاطانه باطل
  const no = [["GET", "/api/personnel"], ["HEAD", "/api/personnel"], ["OPTIONS", "/api/personnel"], ["GET", "/api/periods/3/people"],
    ["POST", "/api/auth/login"], ["POST", "/api/insurance/upload"], ["PUT", "/api/settings"], ["PUT", "/api/form-settings"], ["POST", "/api/inventory/orders"],
    ["POST", "/api/services"], ["POST", "/api/changes"], ["POST", "/api/emdad"], ["POST", "/api/closings"], ["POST", "/api/photos/1"],
    ["POST", "/api/personnelx"], ["POST", "/api/periodsfoo"], ["POST", "/personnel"], ["POST", ""]];
  for (const [m, p] of yes) assert.strictEqual(affectsIndex(m, p), true, `${m} ${p}`);
  for (const [m, p] of no) assert.strictEqual(affectsIndex(m, p), false, `${m} ${p}`);
};

// هر روتری که جدول personnel یا deceased را می‌نویسد، یا ماژول کمکی‌ای را صدا می‌زند که می‌نویسد، باید در فهرست باشد
const WRITES = /\b(INSERT\s+(IGNORE\s+)?INTO|REPLACE\s+INTO|UPDATE|DELETE\s+FROM|TRUNCATE(\s+TABLE)?)\s+`?(personnel|deceased)`?(\s|$|\()/i;
const DYNAMIC = /TRUNCATE TABLE \\?`\$\{|restoreFromFile/;   // پاک‌سازی/بازیابی با نام جدول پویا
const fileOf = (r) => path.join(H.SRV, r.module === "routes/extras" && r.export ? `routes/${r.export}.js` : r.module + ".js");

exports["نمایهٔ پرسنل/فهرست مسیرها کامل است: هر روتر نویسندهٔ personnel/deceased (مستقیم یا با ماژول کمکی) باطل می‌کند"] = async () => {
  const { affectsIndex, INVALIDATING_PATHS } = PI();
  const { ROUTES } = require(path.join(H.SRV, "routeTable.js"));
  const skip = new Set(["ensureTables.js", "setup-db.js", "migrate.js", "app.js"]);   // فقط هنگام راه‌اندازی، پیش از ساخت نمایه
  const helpers = fs.readdirSync(H.SRV).filter((f) => f.endsWith(".js") && !skip.has(f) && WRITES.test(fs.readFileSync(path.join(H.SRV, f), "utf8"))).map((f) => f.replace(/\.js$/, ""));
  assert.ok(helpers.includes("personnelSync"), "personnelSync.js شناخته شود: " + helpers);
  const writers = [];
  for (const r of ROUTES.filter((x) => x.module)) {
    const src = fs.readFileSync(fileOf(r), "utf8");
    const viaHelper = helpers.some((h) => src.includes(`require("../${h}")`));
    if (WRITES.test(src) || viaHelper || DYNAMIC.test(src)) writers.push(r.path);
  }
  for (const p of ["/api/personnel", "/api/periods/:id/people", "/api/advances", "/api/deceased", "/api/backup", "/api/admin"]) assert.ok(writers.includes(p), "شناسایی " + p + " در " + writers);
  for (const p of writers) assert.ok(affectsIndex("POST", p.replace(/:\w+/g, "1")) && affectsIndex("DELETE", p.replace(/:\w+/g, "1") + "/7"), `${p} نمایه را باطل نمی‌کند`);
  // برعکس: هر ردیف فهرست یک مسیر واقعی جدول است (غلط املایی = باطل نشدن بی‌صدا)
  const mounted = ROUTES.map((r) => r.path.toLowerCase());
  for (const b of INVALIDATING_PATHS) assert.ok(mounted.some((m) => m === b || m.startsWith(b + "/")), `${b} در routeTable نیست`);
};

exports["نمایهٔ پرسنل/app.js همان affectsIndex را به کار می‌برد (finish و close)"] = async () => {
  const src = fs.readFileSync(path.join(H.SRV, "app.js"), "utf8");
  assert.ok(/affectsIndex\(req\.method, req\.path\)/.test(src));
  assert.ok(/res\.once\("finish", invalidatePersonnelIndex\)/.test(src) && /res\.once\("close", invalidatePersonnelIndex\)/.test(src));
  assert.ok(!/req\.method !== "GET" && req\.method !== "OPTIONS"\) res\.on\("finish", invalidatePersonnelIndex\)/.test(src), "قاعدهٔ قدیمی «هر نوشتن» نماند");
};

exports["نمایهٔ پرسنل/invalidate بازسازی فوری می‌کند؛ بدون invalidate و بدون تغییر نسخه، دوباره ساخته نمی‌شود"] = async () => {
  const f = path.join(H.SRV, "personnelIndex.js");
  delete require.cache[require.resolve(f)];
  const { searchPersonnel, invalidate } = require(f);
  let builds = 0, rows = [{ id: 1, code: "100", first_name: "علی", last_name: "رضایی", status: "شاغل", updated_at: new Date(0) }];
  const pool = { query: async (sql) => {
    if (/COUNT\(\*\) AS c, MAX/.test(sql)) return [[{ c: rows.length, m: new Date(0) }]];
    if (/FROM deceased/.test(sql)) return [[]];
    builds++; return [rows];
  } };
  const q = () => searchPersonnel(pool, { q: "", status: "", by: "", page: 1, pageSize: 50 });
  assert.strictEqual((await q()).total, 1);
  assert.strictEqual(builds, 1);
  await q(); await q();
  assert.strictEqual(builds, 1, "بدون نوشتن، از حافظه");
  rows = rows.concat([{ id: 2, code: "101", first_name: "مریم", last_name: "احمدی", status: "شاغل", updated_at: new Date(0) }]);
  invalidate();
  assert.strictEqual((await q()).total, 2);
  assert.strictEqual(builds, 2);
};
