// بند ۵۶ (v127): هماهنگی تعریف ایندکس‌های کارایی بین schema.sql، DDL راه‌اندازی و ensureIndexes.
//  • برخورد monthly_changes.idx_mc_date: ایندکس ترکیبی اکنون idx_mc_date_closed (change_date, closed) است؛ idx_mc_date فقط (change_date).
//  • هفت ایندکس کارایی ensureIndexes به CREATE TABLEهای schema.sql اضافه شد؛ ensureIndexes همچنان مسیر سازگاریِ نصب‌های قدیمی است.
// همه‌چیز بدون MySQL: متن منابع + pool ساختگی روی tests/fakeMysql.js (شبیه‌ساز؛ نه MySQL واقعی).
const assert = require("assert");
const fs = require("fs");
require("./helpers");   // db.js را با pool ساختگی عوض می‌کند (ensureTables.js از مسیر auth.js به db.js می‌رسد؛ هیچ اتصال واقعی ساخته نمی‌شود)
const C = require("./schemaConsistency");
const EX = require("./schemaExceptions");
const { FakeMysql } = require("./fakeMysql");
const { ensureIndexes } = require("../server/ensureTables");

const SRC = C.loadSources();
const base = () => C.analyze(SRC, EX);
const sig = (i) => `${i.kind}(${i.cols.join(",")})`;

// هفت ایندکس مصوب بند ۵۶ و ایندکس ترکیبی: [جدول، نام، ستون‌ها به ترتیب]
const SEVEN = [
  ["loan_queue", "idx_lq_code_status", ["code", "status"]],
  ["loan_queue", "idx_lq_status_due", ["status", "due_year", "due_month"]],
  ["monthly_changes", "idx_mc_code_date", ["code", "change_date"]],
  ["advances", "idx_adv_status_date", ["status", "request_date"]],
  ["emdad_loans", "idx_em_status_date", ["status", "request_date"]],
  ["goods_orders", "idx_go_code_date", ["code", "order_date"]],
  ["goods_orders", "idx_go_date", ["order_date", "status"]],
];
const COMPOSITE = ["monthly_changes", "idx_mc_date_closed", ["change_date", "closed"]];

// ایندکس‌های قدیمیِ همین جدول‌ها در v126 که نباید حذف یا عوض شوند
const KEPT = {
  loan_queue: { uq_lq_code_reg: "UNIQUE(code,registration_period_id)", idx_lq_code: "INDEX(code)", idx_lq_due: "INDEX(due_year,due_month)", idx_lq_status: "INDEX(status)" },
  monthly_changes: { idx_mc_code: "INDEX(code)", idx_mc_date: "INDEX(change_date)", idx_mc_closed: "INDEX(closed)" },
  advances: { idx_adv_code: "INDEX(code)", idx_adv_status: "INDEX(status)" },
  emdad_loans: { idx_em_code: "INDEX(code)", idx_em_status: "INDEX(status)" },
  goods_orders: { idx_go_code: "INDEX(code)", idx_go_num: "INDEX(order_number)" },
};

function mutate(field, from, to) {
  const s = { ...SRC };
  assert.strictEqual(s[field].split(from).length - 1, 1, `«${from.slice(0, 70)}» باید دقیقاً یک بار در ${field} باشد`);
  s[field] = s[field].replace(from, () => to);
  return s;
}
const keysOf = (r) => r.findings.map((f) => f.key);

// فهرست want داخل ensureIndexes از متن منبع
function wantList(ensureJs = SRC.ensureJs) {
  const a = ensureJs.indexOf("const want = [");
  const arr = ensureJs.slice(a + "const want = ".length, ensureJs.indexOf("];", a) + 1);
  return JSON.parse(arr.replace(/,\s*\]/g, "]"));
}
const parseCols = (s) => s.replace(/[()\s]/g, "").split(",");

// pool ساختگی روی FakeMysql: فقط دو پرس‌وجوی ensureIndexes (STATISTICS و CREATE INDEX)
function poolOver(fake, opts = {}) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push(sql.replace(/\s+/g, " ").trim());
      if (/information_schema\.STATISTICS/.test(sql)) {
        const t = fake.tables.get(params[0]);
        return [[{ c: t && t.indexes.has(params[1]) ? 1 : 0 }]];
      }
      if (/^CREATE INDEX/.test(sql)) {
        if (opts.failOn && sql.includes(opts.failOn)) { const e = new Error("simulated failure"); e.code = "ER_SIMULATED"; throw e; }
        fake.exec(sql); return [{}];
      }
      throw new Error("unexpected query: " + sql);
    },
  };
}
async function runEnsure(fake, opts) {
  const pool = poolOver(fake, opts), logs = [], warns = [];
  const ol = console.log, ow = console.warn;
  console.log = (...a) => logs.push(a.join(" ")); console.warn = (...a) => warns.push(a.join(" "));
  try { await ensureIndexes(pool); } finally { console.log = ol; console.warn = ow; }
  return { creates: pool.calls.filter((c) => /^CREATE INDEX/.test(c)), logs, warns, calls: pool.calls };
}
const freshFake = () => { const f = new FakeMysql(); f.exec(SRC.schemaSql); return f; };
const NEW_8 = [...SEVEN, COMPOSITE];

// ─────────────────────────────────────────────────────────── (a) هفت ایندکس در schema.sql
exports["(a) schema.sql: هفت ایندکس با نام و ستون‌های مرتب دقیقاً مطابق ensureIndexes"] = () => {
  const m = base().models.schema, want = wantList();
  for (const [t, n, cols] of SEVEN) {
    const i = m.get(t).indexes.get(n);
    assert.ok(i, `${t}.${n} در schema.sql نیست`);
    assert.strictEqual(i.kind, "INDEX");
    assert.deepStrictEqual(i.cols, cols, `${t}.${n} ترتیب/ستون‌ها`);
    const w = want.find((x) => x[0] === t && x[1] === n);
    assert.ok(w, `${t}.${n} در ensureIndexes نیست`);
    assert.deepStrictEqual(parseCols(w[2]), cols, `${t}.${n} در ensureIndexes`);
  }
};

exports["هر ورودی ensureIndexes (۱۲ تا) در schema.sql هم با همان نام و همان ستون‌های مرتب هست؛ نام تکراری نیست"] = () => {
  const m = base().models.schema, want = wantList();
  assert.strictEqual(want.length, 12);
  assert.strictEqual(new Set(want.map((w) => w[1])).size, want.length, "نام ایندکس تکراری در ensureIndexes");
  for (const [t, n, c] of want) {
    const i = m.get(t).indexes.get(n);
    assert.ok(i, `${t}.${n}`);
    assert.deepStrictEqual(i.cols, parseCols(c), `${t}.${n}`);
  }
};

// ─────────────────────────────────────────────────────────── (b) ایندکس ترکیبی idx_mc_date_closed
exports["(b) idx_mc_date_closed (change_date, closed) در schema.sql، DDL راه‌اندازی و ensureIndexes یکی است؛ idx_mc_date فقط (change_date)"] = () => {
  const r = base(), [t, n, cols] = COMPOSITE;
  assert.deepStrictEqual(r.models.schema.get(t).indexes.get(n).cols, cols, "schema.sql");
  assert.deepStrictEqual(r.models.ddl.get(t).indexes.get(n).cols, cols, "DDL ensureTables.js");
  const w = wantList().find((x) => x[0] === t && x[1] === n);
  assert.ok(w, "ensureIndexes"); assert.deepStrictEqual(parseCols(w[2]), cols);
  for (const [label, model] of [["schema.sql", r.models.schema], ["DDL", r.models.ddl]]) assert.deepStrictEqual(model.get(t).indexes.get("idx_mc_date").cols, ["change_date"], `idx_mc_date در ${label}`);
  assert.ok(!wantList().some((x) => x[1] === "idx_mc_date"), "ensureIndexes نباید دیگر نام idx_mc_date را با ستون‌های دیگر بخواهد");
};

exports["ایندکس‌های قدیمیِ پنج جدول حذف یا عوض نشده‌اند؛ ستون/کلید خارجی این جدول‌ها هم همان است"] = () => {
  const m = base().models.schema;
  for (const [t, idx] of Object.entries(KEPT)) for (const [n, s] of Object.entries(idx)) assert.strictEqual(sig(m.get(t).indexes.get(n) || { kind: "?", cols: ["MISSING"] }), s, `${t}.${n}`);
  const fn = SRC.ensureJs.slice(SRC.ensureJs.indexOf("async function ensureIndexes"), SRC.ensureJs.indexOf("async function hasColumn"));
  assert.ok(!/\bDROP\b/i.test(fn), "ensureIndexes نباید هیچ ایندکسی را حذف کند");
};

// ─────────────────────────────────────────────────────────── (c) راه‌اندازی: ساخت یک‌بار و بدون تکرار
exports["(c) نصب تازه (schema.sql): ensureIndexes هیچ ایندکسی نمی‌سازد و هشداری نمی‌دهد"] = async () => {
  const f = freshFake(), before = JSON.stringify(f.snapshot());
  const r = await runEnsure(f);
  assert.deepStrictEqual(r.creates, []);
  assert.deepStrictEqual(r.warns, []);
  assert.strictEqual(r.calls.filter((c) => /STATISTICS/.test(c)).length, 12, "هر ۱۲ ایندکس بررسی می‌شود");
  assert.strictEqual(JSON.stringify(f.snapshot()), before);
};

exports["(c) نصب قدیمی (بدون هشت ایندکس): هر کدام دقیقاً یک بار ساخته می‌شود و حالت نهایی با نصب تازه یکی است؛ اجرای دوم هیچ"] = async () => {
  const fresh = freshFake();
  const old = FakeMysql.fromSnapshot(fresh.snapshot());
  for (const [t, n] of NEW_8) old.tables.get(t).indexes.delete(n);
  old.addRows("advances", 5);
  const r1 = await runEnsure(old);
  assert.deepStrictEqual(r1.warns, []);
  assert.deepStrictEqual(r1.creates.map((c) => /^CREATE INDEX (\w+) ON (\w+) /.exec(c).slice(1, 3).join("@")).sort(), NEW_8.map(([t, n]) => `${n}@${t}`).sort());
  assert.strictEqual(r1.logs.length, 8);
  assert.deepStrictEqual(old.snapshot(), fresh.snapshot().advances ? { ...fresh.snapshot(), advances: { ...fresh.snapshot().advances, rows: 5 } } : null, "نصب قدیمی پس از ensureIndexes = نصب تازه (داده حفظ شد)");
  const r2 = await runEnsure(old);
  assert.deepStrictEqual(r2.creates, []);
  assert.deepStrictEqual(r2.warns, []);
  assert.strictEqual(old.tables.get("monthly_changes").indexes.get("idx_mc_date").cols.join(), "change_date", "ایندکس قدیمی دست نخورد");
};

exports["(c) فقط ایندکس‌های ناموجود ساخته می‌شود (نصب نیمه‌قدیمی)"] = async () => {
  const f = freshFake();
  f.tables.get("goods_orders").indexes.delete("idx_go_date");
  f.tables.get("loan_queue").indexes.delete("idx_lq_code_status");
  const r = await runEnsure(f);
  assert.deepStrictEqual(r.creates.map((c) => c.split(" ")[2]).sort(), ["idx_go_date", "idx_lq_code_status"]);
  assert.deepStrictEqual(r.warns, []);
};

exports["(c) نصب نسخهٔ ۱۲۶ که idx_mc_date را دوستونه داشت: برخوردی نیست؛ idx_mc_date_closed ساخته و idx_mc_date دست‌نخورده می‌ماند"] = async () => {
  const f = freshFake();
  const t = f.tables.get("monthly_changes");
  t.indexes.set("idx_mc_date", { name: "idx_mc_date", kind: "INDEX", cols: ["change_date", "closed"] });
  t.indexes.delete("idx_mc_date_closed");
  const r = await runEnsure(f);
  assert.deepStrictEqual(r.creates.map((c) => c.split(" ")[2]), ["idx_mc_date_closed"]);
  assert.deepStrictEqual(r.warns, [], "هیچ خطای ER_DUP_KEYNAME یا هشداری نباید باشد");
  assert.strictEqual(t.indexes.get("idx_mc_date").cols.join(), "change_date,closed", "حذف نمی‌شود (مسیر امن حذف اثبات نشده)");
  assert.deepStrictEqual((await runEnsure(f)).creates, []);
};

exports["(c) خطا در ساخت یک ایندکس بقیه را متوقف نمی‌کند (رفتار قبلی حفظ شد)"] = async () => {
  const f = freshFake();
  for (const [t, n] of [["advances", "idx_adv_status_date"], ["emdad_loans", "idx_em_status_date"]]) f.tables.get(t).indexes.delete(n);
  const r = await runEnsure(f, { failOn: "idx_adv_status_date" });
  assert.strictEqual(r.warns.length, 1);
  assert.ok(/idx_adv_status_date/.test(r.warns[0]));
  assert.ok(f.tables.get("emdad_loans").indexes.has("idx_em_status_date"));
};

exports["شبیه‌ساز، برخورد هم‌نام را مثل MySQL رد می‌کند (1061)؛ پس آزمون‌های بالا واقعاً برخورد را می‌گیرند"] = () => {
  const f = freshFake();
  assert.throws(() => f.exec("CREATE INDEX idx_mc_date ON monthly_changes (change_date, closed)"), (e) => e.errno === 1061 && e.code === "ER_DUP_KEYNAME");
};

exports["schema.sql کامل (با ایندکس‌های تازه) روی شبیه‌ساز دوبار بدون خطا و بدون تغییر اجرا می‌شود"] = () => {
  const f = freshFake(), s1 = JSON.stringify(f.snapshot());
  f.exec(SRC.schemaSql);
  assert.strictEqual(JSON.stringify(f.snapshot()), s1);
  for (const [t, n, cols] of NEW_8) assert.strictEqual(f.tables.get(t).indexes.get(n).cols.join(), cols.join(), `${t}.${n}`);
};

// ─────────────────────────────────────────────────────────── (d) ممیزی: دیگر اختلاف گزارش نمی‌دهد و ضعیف هم نشده است
exports["(d) ممیزی: هشت اختلاف ایندکس گزارش نمی‌شوند و در knownDrift هم نیستند؛ هیچ اختلاف/ورودی کهنه‌ای نیست"] = () => {
  const r = base(), ev = C.evaluate(r, EX);
  const gone = NEW_8.map(([t, n]) => n);
  assert.deepStrictEqual(r.findings.filter((f) => gone.includes(f.object) || f.code === "INDEX_NAME_COLLISION").map(C.fmt), []);
  assert.deepStrictEqual(EX.knownDrift.filter((k) => gone.some((n) => k.key.endsWith("|" + n)) || /idx_mc_date$/.test(k.key)), []);
  assert.deepStrictEqual(r.findings.map(C.fmt), [], "اختلافی باقی نمانده");
  assert.deepStrictEqual([ev.unexpected.length, ev.staleDrift.length], [0, 0]);
  assert.deepStrictEqual(EX.knownDrift, [], "هیچ اختلاف شناخته‌شدهٔ بازی نمانده؛ ثبت تازه فقط با تأیید");
};

exports["(d) چکر ضعیف نشده: بازگرداندن نام برخوردکننده ← INDEX_NAME_COLLISION با فایل و ایندکس"] = () => {
  const r = C.analyze(mutate("ensureJs", '"idx_mc_date_closed", "(change_date, closed)"]', '"idx_mc_date", "(change_date, closed)"]'), EX);
  const f = r.findings.find((x) => x.key === "INDEX_NAME_COLLISION|monthly_changes|idx_mc_date");
  assert.ok(f && f.file === "server/ensureTables.js", r.findings.map(C.fmt).join("\n"));
};

exports["(d) چکر ضعیف نشده: ترتیب ستون ایندکس در schema.sql عوض شود ← INDEX_DEF_MISMATCH"] = () => {
  const r = C.analyze(mutate("schemaSql", "INDEX idx_go_code_date (code, order_date)", "INDEX idx_go_code_date (order_date, code)"), EX);
  const f = r.findings.find((x) => x.key === "INDEX_DEF_MISMATCH|goods_orders|idx_go_code_date");
  assert.ok(f && /INDEX\(code,order_date\)/.test(f.message) && /INDEX\(order_date,code\)/.test(f.message), f && f.message);
};

exports["(d) چکر ضعیف نشده: حذف یکی از هفت ایندکس از schema.sql ← INDEX_ONLY_IN_STARTUP؛ حذف آن از ensureIndexes ← INDEX_ONLY_IN_SCHEMA"] = () => {
  const a = C.analyze(mutate("schemaSql", ",\n  INDEX idx_lq_status_due (status, due_year, due_month)\n) ENGINE=InnoDB;", "\n) ENGINE=InnoDB;"), EX);
  assert.deepStrictEqual(keysOf(a), ["INDEX_ONLY_IN_STARTUP|loan_queue|idx_lq_status_due"]);
  const b = C.analyze(mutate("ensureJs", '    ["advances", "idx_adv_status_date", "(status, request_date)"],\n', ""), EX);
  assert.deepStrictEqual(keysOf(b), ["INDEX_ONLY_IN_SCHEMA|advances|idx_adv_status_date"]);
};

exports["(d) چکر ضعیف نشده: ستون‌های idx_mc_date_closed در DDL با schema.sql فرق کند ← INDEX_DEF_MISMATCH"] = () => {
  const r = C.analyze(mutate("ensureJs", "INDEX idx_mc_date_closed (change_date, closed)", "INDEX idx_mc_date_closed (closed, change_date)"), EX);
  assert.ok(keysOf(r).includes("INDEX_DEF_MISMATCH|monthly_changes|idx_mc_date_closed"), keysOf(r).join());
};

exports["(d) چکر ضعیف نشده: ایندکس تازه فقط در ensureIndexes ← INDEX_ONLY_IN_STARTUP؛ فقط در schema.sql (جدول DDL) ← INDEX_ONLY_IN_SCHEMA"] = () => {
  const a = C.analyze(mutate("ensureJs", '    ["advances", "idx_adv_code", "(code)"],', '    ["advances", "idx_adv_code", "(code)"],\n    ["advances", "idx_adv_zz", "(code, status)"],'), EX);
  assert.deepStrictEqual(keysOf(a), ["INDEX_ONLY_IN_STARTUP|advances|idx_adv_zz"]);
  const b = C.analyze(mutate("schemaSql", "INDEX idx_adv_status_date (status, request_date)", "INDEX idx_adv_status_date (status, request_date), INDEX idx_adv_zz (code, status)"), EX);
  assert.deepStrictEqual(keysOf(b), ["INDEX_ONLY_IN_SCHEMA|advances|idx_adv_zz"]);
};
