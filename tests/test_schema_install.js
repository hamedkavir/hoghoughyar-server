// بند ۵۵ (v127): schema.sql برای نصب تازه و اجرای مجدد امن است — هر ۳۰ دستور ALTER ... ADD COLUMN محافظ دقیقِ «همین ستون در همین جدول» دارد.
// هیچ MySQL واقعی‌ای در این آزمون نیست: متن واقعی schema.sql روی موتور ساختگی tests/fakeMysql.js اجرا می‌شود (شبیه‌ساز، نه MySQL!)
// و مسیر server/setup-db.js با mysql2 ساختگی در یک فرایند جدا. تأیید روی MySQL 8 واقعی در PLAN.md «اجرا نشد» ثبت شده است.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const C = require("./schemaConsistency");
const EX = require("./schemaExceptions");
const { FakeMysql } = require("./fakeMysql");

const ROOT = C.ROOT;
const SCHEMA = fs.readFileSync(path.join(ROOT, "schema.sql"), "utf8");
const analyze = (schemaSql) => C.analyze({ ...C.loadSources(), schemaSql }, EX);

// تعریف‌های اصلی ۳۰ ستون، عیناً از schema.sql نسخهٔ ۱۲۶ (پیش از بند ۵۵): [جدول، ستون، تعریف]
const ORIGINAL_30 = [
  ["users", "nav_order", "JSON NULL"],
  ["personnel", "ledger", "VARCHAR(60) NOT NULL DEFAULT ''"],
  ["personnel", "extra", "JSON NULL"],
  ["people", "bank_account", "VARCHAR(50) NOT NULL DEFAULT ''"],
  ["people", "shaba", "VARCHAR(30) NOT NULL DEFAULT ''"],
  ["people", "bank_name", "VARCHAR(80) NOT NULL DEFAULT ''"],
  ["people", "bank_frozen", "TINYINT(1) NOT NULL DEFAULT 0"],
  ["personnel", "advance_owner", "VARCHAR(100) NOT NULL DEFAULT ''"],
  ["personnel", "job_role", "VARCHAR(100) NOT NULL DEFAULT ''"],
  ["personnel", "job_rank", "VARCHAR(30) NOT NULL DEFAULT ''"],
  ["personnel", "job_group", "VARCHAR(30) NOT NULL DEFAULT ''"],
  ["personnel", "mehr_account", "VARCHAR(50) NOT NULL DEFAULT ''"],
  ["personnel", "insurance_code", "VARCHAR(20) NOT NULL DEFAULT ''"],
  ["loan_queue", "g_code", "VARCHAR(50) NULL"],
  ["loan_queue", "g_name", "VARCHAR(120) NULL"],
  ["loan_queue", "g_national_id", "VARCHAR(20) NULL"],
  ["loan_queue", "g_birth_date", "VARCHAR(10) NULL"],
  ["loan_queue", "g_mobile", "VARCHAR(30) NULL"],
  ["loan_queue", "g_workplace", "VARCHAR(150) NULL"],
  ["mehr_loans", "fee_percent", "DECIMAL(5,2) NOT NULL DEFAULT 4"],
  ["mehr_loans", "turn_date", "VARCHAR(10) NOT NULL DEFAULT ''"],
  ["mehr_loans", "received_date", "VARCHAR(10) NOT NULL DEFAULT ''"],
  ["mehr_loans", "fail_reason", "VARCHAR(255) NOT NULL DEFAULT ''"],
  ["deduction_summary", "remaining_amount", "DECIMAL(20,2) NULL"],
  ["advances", "account_owner", "VARCHAR(100) NOT NULL DEFAULT ''"],
  ["institutions", "letter_code", "VARCHAR(30) NOT NULL DEFAULT ''"],
  ["advances", "closed", "TINYINT(1) NOT NULL DEFAULT 0"],
  ["advances", "closing_id", "INT UNSIGNED NULL"],
  ["emdad_loans", "closed", "TINYINT(1) NOT NULL DEFAULT 0"],
  ["emdad_loans", "closing_id", "INT UNSIGNED NULL"],
];

const fresh = () => { const f = new FakeMysql(); f.exec(SCHEMA); return f; };
const adds = (f) => f.log.filter((l) => l.kind === "ALTER_ADD_COLUMN");
function mutate(from, to, text = SCHEMA) {
  assert.strictEqual(text.split(from).length - 1, 1, `متن «${from.slice(0, 60)}» باید دقیقاً یک بار باشد`);
  return text.replace(from, () => to);
}
const guardOf = (t, c) => `TABLE_NAME = '${t}' AND COLUMN_NAME = '${c}') = 0,`;
function throws(fn, errno, code) {
  try { fn(); } catch (e) { assert.strictEqual(e.errno, errno, `انتظار خطای ${errno} ${code}، گرفتم: ${e.message}`); assert.strictEqual(e.code, code); return e; }
  assert.fail(`انتظار خطای ${errno} ${code} بود ولی خطایی نیامد`);
}

// ─────────────────────────────────────────────────────────── ساختار متن schema.sql
exports["schema.sql: هر ۳۰ ADD COLUMN محافظ‌دار است و ALTER ... ADD بدون محافظ نمانده"] = () => {
  const r = analyze(SCHEMA);
  assert.strictEqual(r.stats.guarded.guarded, 30);
  assert.deepStrictEqual(r.findings.filter((f) => /^(GUARD_|SCHEMA_NOT_RERUNNABLE|SQL_SEQUENCE)/.test(f.code)).map(C.fmt), []);
  const bare = C.splitStatements(C.blankSqlComments(SCHEMA)).filter((s) => /^ALTER\s+TABLE\b/i.test(s.text) && /\bADD\b/i.test(s.text) && !/^ALTER TABLE \w+ MODIFY/i.test(s.text));
  assert.deepStrictEqual(bare.map((s) => s.text), [], "ALTER ... ADD بدون محافظ");
};

exports["تعریف اصلی هر ۳۰ ستون (نوع، null، پیش‌فرض) عیناً حفظ شده و ترتیب همان است"] = () => {
  const re = /SET @sql_guard = IF\(\s*\(SELECT COUNT\(\*\) FROM information_schema\.COLUMNS WHERE TABLE_SCHEMA = DATABASE\(\) AND TABLE_NAME = '(\w+)' AND COLUMN_NAME = '(\w+)'\) = 0,\s*'((?:[^']|'')*)',\s*'DO 0'\);/g;
  const found = [...SCHEMA.matchAll(re)].map((m) => {
    const alter = m[3].replace(/''/g, "'");
    const d = new RegExp(`^ALTER TABLE ${m[1]} ADD COLUMN ${m[2]} ([\\s\\S]+)$`).exec(alter);
    assert.ok(d, "متن ALTER با شرط محافظ نمی‌خواند: " + alter);
    return [m[1], m[2], d[1]];
  });
  assert.deepStrictEqual(found, ORIGINAL_30);
};

exports["بدون سازوکار بلعیدن خطا: HANDLER، DELIMITER، IF NOT EXISTS روی ADD COLUMN، --force و IGNORE جز INSERT IGNORE settings نیست"] = () => {
  const body = C.blankSqlComments(SCHEMA);
  assert.ok(!/\b(CONTINUE|EXIT)\s+HANDLER\b|\bDELIMITER\b|ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS|\bSIGNAL\b|CREATE\s+(PROCEDURE|FUNCTION)/i.test(body));
  const ignores = [...body.matchAll(/\bIGNORE\b[^;]*/gi)].map((m) => m[0].replace(/\s+/g, " "));
  assert.strictEqual(ignores.length, 1, "فقط یک IGNORE مجاز است: " + ignores.join(" | "));
  assert.ok(/^IGNORE INTO settings\b/.test(ignores[0]), ignores[0]);
  const setup = fs.readFileSync(path.join(ROOT, "server", "setup-db.js"), "utf8");
  assert.ok(/process\.exitCode = 1/.test(setup) && !/--force|ignore.?errors/i.test(setup));
};

exports["محافظ‌ها فقط ASCII دارند و کل schema.sql هنوز بدون متن فارسی در دستورهای SQL است"] = () => {
  assert.deepStrictEqual(analyze(SCHEMA).nonAscii, []);
};

// ─────────────────────────────────────────────────────────── (a) نصب تازه
exports["(a) نصب تازه: بدون خطا؛ چهار ستون mehr_loans که CREATE دارد رد می‌شوند و ۲۶ ستون دیگر اضافه می‌شود"] = () => {
  const f = fresh();
  assert.strictEqual(f.tables.size, analyze(SCHEMA).stats.schemaTables);
  assert.strictEqual(f.log.filter((l) => l.kind === "NOOP").length, 4, "تعداد محافظ‌هایی که رد شدند");
  assert.strictEqual(adds(f).length, 26);
  const added = new Set(adds(f).map((a) => a.table + "." + a.column));
  for (const c of ["fee_percent", "turn_date", "received_date", "fail_reason"]) assert.ok(!added.has("mehr_loans." + c), c + " نباید دوباره اضافه شود");
  for (const [t, c] of ORIGINAL_30) assert.ok(f.tables.get(t).columns.has(c), `${t}.${c}`);
  assert.ok(f.tables.has("schema_migrations") && f.tables.has("vefagh_ops"), "جدول‌های پس از نقطهٔ شکست قبلی (خط ۶۷۶) باید ساخته شوند");
  assert.strictEqual(f.log.filter((l) => l.kind === "ALTER_MODIFY_COLUMN").length, 1);
};

exports["نصب تازه روی شبیه‌ساز با مدل ایستای چکر یکی است (ستون‌ها و نوع‌ها)"] = () => {
  const f = fresh(), model = analyze(SCHEMA).models.schema, snap = f.snapshot();
  assert.deepStrictEqual(Object.keys(snap), [...model.keys()].sort());
  for (const [n, t] of model) assert.deepStrictEqual(snap[n].columns, Object.fromEntries([...t.columns].sort().map(([k, c]) => [k, c.sig])), n);
};

exports["هم‌ارزی: نسخهٔ بدون محافظ (مثل v126) روی شبیه‌ساز با 1060 در mehr_loans.fee_percent می‌شکند"] = () => {
  const guard = /SET @sql_guard = IF\(\s*\(SELECT COUNT\(\*\)[^;]*COLUMN_NAME = 'fee_percent'\) = 0,\s*'[^']*',\s*'DO 0'\);\s*PREPARE sql_guard_stmt FROM @sql_guard; EXECUTE sql_guard_stmt; DEALLOCATE PREPARE sql_guard_stmt;/;
  assert.ok(guard.test(SCHEMA));
  const bare = SCHEMA.replace(guard, "ALTER TABLE mehr_loans ADD COLUMN fee_percent DECIMAL(5,2) NOT NULL DEFAULT 4;");
  const e = throws(() => new FakeMysql().exec(bare), 1060, "ER_DUP_FIELDNAME");
  assert.ok(/fee_percent/.test(e.message));
};

// ─────────────────────────────────────────────────────────── (b) نصب قدیمی
exports["(b) نصب قدیمی: ستون‌های ناموجود (mehr_loans، users، loan_queue، …) افزوده می‌شوند، تعریف دقیق است و داده می‌ماند"] = () => {
  const base = fresh();
  const old = FakeMysql.fromSnapshot(base.snapshot());
  const dropped = [["mehr_loans", "fee_percent"], ["mehr_loans", "turn_date"], ["mehr_loans", "received_date"], ["mehr_loans", "fail_reason"], ["users", "nav_order"], ["loan_queue", "g_code"], ["people", "bank_frozen"], ["advances", "closed"]];
  for (const [t, c] of dropped) old.tables.get(t).columns.delete(c);
  old.addRows("mehr_loans", 7); old.addRows("users", 3);
  old.exec(SCHEMA);
  assert.deepStrictEqual(adds(old).map((a) => a.table + "." + a.column).sort(), dropped.map(([t, c]) => t + "." + c).sort());
  assert.deepStrictEqual(old.snapshot().mehr_loans.columns, base.snapshot().mehr_loans.columns);
  for (const [t, c] of dropped) assert.strictEqual(old.tables.get(t).columns.get(c).sig, base.tables.get(t).columns.get(c).sig, `${t}.${c}`);
  assert.strictEqual(old.tables.get("mehr_loans").rows, 7); assert.strictEqual(old.tables.get("users").rows, 3);
};

exports["محافظ دقیقِ «همین جدول»: ستونی با همان نام در جدول دیگر مانع افزودن نمی‌شود (advances.closed ≠ emdad_loans.closed)"] = () => {
  const old = FakeMysql.fromSnapshot(fresh().snapshot());
  old.tables.get("emdad_loans").columns.delete("closed");
  assert.ok(old.tables.get("advances").columns.has("closed"));
  old.exec(SCHEMA);
  assert.deepStrictEqual(adds(old).map((a) => a.table + "." + a.column), ["emdad_loans.closed"]);
};

exports["(b) نصب خیلی قدیمی: mehr_loans بدون ۴ ستون و با enum قدیمی → ستون‌ها افزوده و status با MODIFY همگرا می‌شود"] = () => {
  const old = FakeMysql.fromSnapshot(fresh().snapshot());
  const t = old.tables.get("mehr_loans");
  for (const c of ["fee_percent", "turn_date", "received_date", "fail_reason"]) t.columns.delete(c);
  t.columns.set("status", { name: "status", sig: "ENUM('pending','paid','cancelled') NOT NULL DEFAULT 'pending'", def: null });
  old.exec(SCHEMA);
  assert.strictEqual(t.columns.get("status").sig, "ENUM('pending','paid','failed','cancelled') NOT NULL DEFAULT 'pending'");
  assert.strictEqual(adds(old).length, 4);
};

// ─────────────────────────────────────────────────────────── (c) اجرای مجدد
exports["(c) اجرای دوم و سوم: بدون خطا، هیچ ADD COLUMN اجرا نمی‌شود، وضعیت دقیقاً یکی است (هر ۳۰ دستور)"] = () => {
  const f = fresh();
  const s1 = JSON.stringify(f.snapshot());
  for (let run = 2; run <= 3; run++) {
    const n = f.log.length;
    f.exec(SCHEMA);
    assert.strictEqual(f.log.slice(n).filter((l) => l.kind === "ALTER_ADD_COLUMN").length, 0, "اجرای " + run);
    assert.strictEqual(f.log.slice(n).filter((l) => l.kind === "NOOP").length, 30, "هر ۳۰ محافظ باید رد شوند");
    assert.strictEqual(JSON.stringify(f.snapshot()), s1);
  }
};

// ─────────────────────────────────────────────────────────── (d) خطاهای نامرتبط پنهان نمی‌شوند
exports["(d) جدول ناموجود: محافظ فقط ستون را می‌سنجد، ALTER با 1146 می‌شکند و نصب متوقف می‌شود"] = () => {
  const m = SCHEMA.indexOf("CREATE TABLE IF NOT EXISTS deduction_summary (");
  assert.ok(m > 0);
  const end = SCHEMA.indexOf(";", m) + 1;
  const broken = SCHEMA.slice(0, m) + SCHEMA.slice(end);
  const f = new FakeMysql();
  const e = throws(() => f.exec(broken), 1146, "ER_NO_SUCH_TABLE");
  assert.ok(/deduction_summary/.test(e.message));
  assert.ok(!f.tables.has("schema_migrations"), "پس از خطا نباید ادامه دهد");
};

exports["(d) خطای نحوی در متن ALTER داخل محافظ: PREPARE با 1064 می‌شکند (نه بلعیده می‌شود)"] = () => {
  const bad = mutate("ALTER TABLE users ADD COLUMN nav_order JSON NULL'", "ALTER TABLE users ADD COLUMN nav_order JSON NULL ??? garbage'");
  throws(() => new FakeMysql().exec(bad), 1064, "ER_PARSE_ERROR");
};

exports["(d) نبود دسترسی ALTER: خطای 1142 می‌رسد و ستون بی‌صدا رد نمی‌شود"] = () => {
  const f = new FakeMysql({ deny: ["ALTER"] });
  throws(() => f.exec(SCHEMA), 1142, "ER_TABLEACCESS_DENIED_ERROR");
  assert.ok(!f.tables.get("users").columns.has("nav_order"));
  const g = new FakeMysql({ deny: ["CREATE"] });
  throws(() => g.exec(SCHEMA), 1142, "ER_TABLEACCESS_DENIED_ERROR");
};

exports["(d) محافظ اشتباه (ستونِ دیگر را می‌سنجد): ALTER روی ستون موجود اجرا و با 1060 می‌شکند؛ چکر هم GUARD_MISMATCH می‌دهد"] = () => {
  const bad = mutate(guardOf("mehr_loans", "fee_percent"), guardOf("mehr_loans", "fee_percent_x"));
  const e = throws(() => new FakeMysql().exec(bad), 1060, "ER_DUP_FIELDNAME");
  assert.ok(/fee_percent/.test(e.message));
  const f = analyze(bad).findings.find((x) => x.key === "GUARD_MISMATCH|mehr_loans|fee_percent_x");
  assert.ok(f && f.file === "schema.sql" && /mehr_loans\.fee_percent_x/.test(C.fmt(f)), C.fmt(f || {}));
};

exports["(d) خطای واقعی دیگر در میانهٔ فایل (FK به جدول ناموجود) با 1824 می‌شکند؛ شبیه‌ساز دستور ناشناخته را رد می‌کند"] = () => {
  const bad = SCHEMA + "\nCREATE TABLE IF NOT EXISTS zz (id INT UNSIGNED PRIMARY KEY, a INT UNSIGNED NULL, CONSTRAINT fk_zz FOREIGN KEY (a) REFERENCES nowhere(id)) ENGINE=InnoDB;\n";
  throws(() => new FakeMysql().exec(bad), 1824, "ER_FK_CANNOT_OPEN_PARENT");
  assert.throws(() => new FakeMysql().exec("DROP TABLE users;"), /FAKE_UNSUPPORTED/);
};

// ─────────────────────────────────────────────────────────── چکر ایستا: جهش‌ها
exports["چکر: ALTER ADD COLUMN بدون محافظ ← SCHEMA_NOT_RERUNNABLE؛ ALTER تکراری بدون محافظ ← SQL_SEQUENCE"] = () => {
  const r = analyze(SCHEMA + "\nALTER TABLE users ADD COLUMN extra_zz INT NULL;\nALTER TABLE users ADD COLUMN nav_order JSON NULL;\n");
  assert.ok(r.findings.some((f) => f.code === "SCHEMA_NOT_RERUNNABLE" && f.file === "schema.sql"));
  assert.ok(r.findings.some((f) => f.key === "SQL_SEQUENCE|users|nav_order"));
};

exports["چکر: تعریف محافظ‌دار با تعریف CREATE ناسازگار ← GUARD_DEF_MISMATCH (نصب تازه و قدیمی دو تعریف می‌شود)"] = () => {
  const bad = mutate("ALTER TABLE mehr_loans ADD COLUMN fee_percent DECIMAL(5,2) NOT NULL DEFAULT 4'", "ALTER TABLE mehr_loans ADD COLUMN fee_percent DECIMAL(6,2) NOT NULL DEFAULT 4'");
  const f = analyze(bad).findings.find((x) => x.key === "GUARD_DEF_MISMATCH|mehr_loans|fee_percent");
  assert.ok(f && /DECIMAL\(6,2\)/.test(f.message) && /DECIMAL\(5,2\)/.test(f.message), f && f.message);
};

exports["چکر: دم بلوک محافظ ناقص یا ALTER چندبخشی/جدول نامتناظر ← GUARD_MISMATCH"] = () => {
  const noTail = mutate("PREPARE sql_guard_stmt FROM @sql_guard; EXECUTE sql_guard_stmt; DEALLOCATE PREPARE sql_guard_stmt;\n\n-- v42", "PREPARE sql_guard_stmt FROM @sql_guard; EXECUTE sql_guard_stmt;\n\n-- v42");
  assert.ok(analyze(noTail).findings.some((f) => f.code === "GUARD_MISMATCH"));
  const wrongTable = mutate(guardOf("loan_queue", "g_code"), guardOf("personnel", "g_code"));
  assert.ok(analyze(wrongTable).findings.some((f) => f.code === "GUARD_MISMATCH"), "guard for another table");
  const multi = mutate("'ALTER TABLE users ADD COLUMN nav_order JSON NULL'", "'ALTER TABLE users ADD COLUMN nav_order JSON NULL, ADD COLUMN zz INT NULL'");
  assert.ok(analyze(multi).findings.some((f) => f.key === "GUARD_MISMATCH|users|nav_order"));
};

// ─────────────────────────────────────────────────────────── مسیر واقعی server/setup-db.js با mysql2 ساختگی (فرایند جدا)
function runSetupDb(extraEnv, statePath, logPath) {
  const r = spawnSync(process.execPath, ["-r", path.join(__dirname, "fakeMysql2Preload.js"), path.join(ROOT, "server", "setup-db.js")], {
    cwd: path.join(ROOT, "server"), encoding: "utf8", timeout: 60000,
    env: { PATH: process.env.PATH, DB_USER: "test_user", DB_NAME: "payslip_test_db", FAKE_STATE: statePath, FAKE_LOG: logPath, ...extraEnv },
  });
  return { ...r, info: fs.existsSync(logPath) ? JSON.parse(fs.readFileSync(logPath, "utf8")) : null };
}

exports["setup-db.js: نصب تازه (پایگاه‌داده هنوز نیست) و اجرای مجدد (پایگاه‌داده هست)؛ یک query چندجمله‌ای و بدون بلعیدن خطا"] = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "schema-install-"));
  const st = path.join(dir, "state.json"), lg = path.join(dir, "log.json");
  try {
    const a = runSetupDb({ FAKE_DB_EXISTS: "0" }, st, lg);
    assert.strictEqual(a.status, 0, a.stderr + a.stdout);
    assert.ok(/آماده است \(43 جدول\)/.test(a.stdout), a.stdout);
    const big = a.info.calls.filter((c) => c.kind === "query" && c.bytes > 10000);
    assert.strictEqual(big.length, 1, "کل فایل در یک conn.query");
    assert.ok(big[0].hasCreateDatabase && a.info.calls.filter((c) => c.kind === "connect").every((c) => c.multipleStatements));
    assert.strictEqual(a.info.log.filter((l) => l.kind === "ALTER_ADD_COLUMN").length, 26);
    const snap1 = fs.readFileSync(st, "utf8");

    const b = runSetupDb({}, st, lg);                         // اجرای دوم: پایگاه‌داده از قبل هست
    assert.strictEqual(b.status, 0, b.stderr + b.stdout);
    const big2 = b.info.calls.filter((c) => c.kind === "query" && c.bytes > 10000);
    assert.ok(!big2[0].hasCreateDatabase, "خط CREATE DATABASE باید حذف شود");
    assert.strictEqual(b.info.log.filter((l) => l.kind === "ALTER_ADD_COLUMN").length, 0);
    assert.strictEqual(fs.readFileSync(st, "utf8"), snap1, "وضعیت پس از اجرای دوم تغییر نکرد");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};

exports["setup-db.js: خطای واقعی (نبود دسترسی ALTER) با کد خروج 1 و پیام می‌رسد، بلعیده نمی‌شود"] = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "schema-install-"));
  try {
    const r = runSetupDb({ FAKE_DB_EXISTS: "0", FAKE_DENY: "ALTER" }, path.join(dir, "s.json"), path.join(dir, "l.json"));
    assert.strictEqual(r.status, 1);
    assert.ok(/ساخت پایگاه‌داده ناموفق بود/.test(r.stderr) && /ALTER command denied/.test(r.stderr), r.stderr);
    assert.ok(!/آماده است/.test(r.stdout));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};

exports["شبیه‌ساز فقط در tests است و هیچ اتصال واقعی نمی‌سازد"] = () => {
  for (const f of ["fakeMysql.js", "fakeMysql2Preload.js"]) {
    const t = fs.readFileSync(path.join(__dirname, f), "utf8").replace(/\/\/[^\n]*/g, "");
    assert.ok(!/require\(\s*["'](mysql2|net|tls|http|https)/.test(t), f);
  }
};
