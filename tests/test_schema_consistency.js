// هماهنگی ایستای ساختار پایگاه‌داده — نسخهٔ ۱۲۶، بند ۵۴ PLAN.md
// schema.sql  ↔  server/ensureTables.js (+ app.js)  ↔  migrations/ (خودکار ۰۰۶؛ SQL تاریخی ۰۰۲–۰۰۵).
// هیچ اتصال به دیتابیس، هیچ mysql2، و هیچ اجرای SQL نیست: همه‌چیز فقط متنِ فایل‌هاست.
// منطق در tests/schemaConsistency.js؛ اختلاف‌های عمدی و اختلاف‌های واقعیِ گزارش‌شده در tests/schemaExceptions.js (مستند).
// گزارش خواندنی کامل:  node tests/schemaConsistency.js
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const C = require("./schemaConsistency");
const EX = require("./schemaExceptions");
const { listMigrations } = require("../server/migrate");

const SRC = C.loadSources();
const base = () => C.analyze(SRC, EX);
const keys = (r) => r.findings.map((f) => f.key);
const find = (r, key) => r.findings.find((f) => f.key === key);

// نسخهٔ جهش‌یافتهٔ منابع (متن درون‌حافظه؛ هیچ فایلی روی دیسک تغییر نمی‌کند). from باید دقیقاً یک بار در منبع باشد.
function mutate(field, from, to) {
  const s = { ...SRC, migrationFiles: SRC.migrationFiles.map((f) => ({ ...f })) };
  if (field.startsWith("migrations/")) {
    const f = s.migrationFiles.find((x) => "migrations/" + x.name === field);
    assert.ok(f, "فایل migrations پیدا نشد: " + field);
    assert.strictEqual(f.text.split(from).length - 1, 1, `متن «${from}» باید دقیقاً یک بار در ${field} باشد`);
    f.text = f.text.replace(from, () => to);
  } else {
    assert.strictEqual(s[field].split(from).length - 1, 1, `متن «${from}» باید دقیقاً یک بار در ${field} باشد`);
    s[field] = s[field].replace(from, () => to);
  }
  return s;
}
const hasFinding = (r, key, file) => { const f = find(r, key); assert.ok(f, `اختلاف «${key}» گزارش نشد؛ گزارش‌شده‌ها:\n${r.findings.map(C.fmt).join("\n")}`); if (file) assert.strictEqual(f.file, file, `فایل اختلاف ${key}`); return f; };

// ─────────────────────────────────────────────────────────── مخزن واقعی
exports["مخزن واقعی: هیچ اختلاف جدید/ناشناخته‌ای نیست (گزارش شامل فایل، جدول و ستون/ایندکس)"] = () => {
  const ev = C.evaluate(base(), EX);
  assert.deepStrictEqual(ev.unexpected.map(C.fmt), [], "اختلاف جدید بین schema.sql / ensureTables.js / migrations پیدا شد (هیچ‌چیز را بدون تأیید مالک تغییر ندهید؛ گزارش کنید)");
};

exports["مخزن واقعی: فهرست اختلاف‌های شناخته‌شده کهنه نیست (اصلاح‌شده‌ها باید از schemaExceptions.js حذف شوند)"] = () => {
  const ev = C.evaluate(base(), EX);
  assert.deepStrictEqual(ev.staleDrift.map((k) => k.key), [], "ورودی knownDrift که دیگر رخ نمی‌دهد");
  assert.deepStrictEqual(ev.staleIntentional, [], "ورودی عمدی/مستندی که دیگر استفاده نمی‌شود");
};

exports["ساختارهای پشتیبانی‌نشده: هر مورد صریح فهرست شده؛ مورد ناشناخته یا کهنه نداریم"] = () => {
  const ev = C.evaluate(base(), EX);
  assert.deepStrictEqual(ev.unexpectedUnsupported.map(C.fmtU), [], "ساختار تازه‌ای که تحلیل ایستا نمی‌فهمد (بی‌صدا هم‌ارز فرض نمی‌شود)");
  assert.deepStrictEqual(ev.staleUnsupported.map((k) => k.key), []);
};

exports["هر اختلاف شناخته‌شده شدت و توضیح دارد و شکل کلیدش درست است"] = () => {
  for (const k of EX.knownDrift) {
    assert.ok(/^[A-Z_]+\|[a-z_]*\|[A-Za-z_]+$/.test(k.key), "کلید نامعتبر: " + k.key);
    assert.ok(["high", "medium", "low"].includes(k.severity), "شدت نامعتبر: " + k.key);
    assert.ok(k.summary && k.summary.length > 5, "بدون توضیح: " + k.key);
  }
  assert.strictEqual(new Set(EX.knownDrift.map((k) => k.key)).size, EX.knownDrift.length, "کلید تکراری");
};

exports["گزارش خطا: نام فایل، جدول و ستون/ایندکس را دارد"] = () => {
  // نمونه با جهش: بازگرداندن نام قدیمیِ برخوردکننده در ensureIndexes (v126)
  const r = C.analyze(mutate("ensureJs", '["monthly_changes", "idx_mc_date_closed", "(change_date, closed)"]', '["monthly_changes", "idx_mc_date", "(change_date, closed)"]'), EX);
  const f = find(r, "INDEX_NAME_COLLISION|monthly_changes|idx_mc_date");
  assert.ok(f, "نمونه برای قالب گزارش");
  const line = C.fmt(f);
  assert.ok(line.includes("server/ensureTables.js:" + f.line), line);
  assert.ok(line.includes("monthly_changes.idx_mc_date"), line);
  assert.ok(/INDEX\(change_date,closed\)/.test(line) && /INDEX\(change_date\)/.test(line), line);
};

exports["schema.sql: هیچ نویسهٔ غیر ASCII داخل دستورهای SQL نیست (پشتوانهٔ اختلاف عمدی پیش‌فرض‌های فارسی)"] = () => {
  assert.deepStrictEqual(base().nonAscii, []);
};

exports["پیش‌فرض‌های ترمیم‌شده با repairBrokenDefaults در schema.sql همان '' هستند"] = () => {
  const m = base().models.schema;
  for (const [t, c] of [["settings", "unit"], ["products", "unit"], ["goods_order_items", "unit"]]) {
    assert.strictEqual(m.get(t).columns.get(c).def.def, "''", `${t}.${c}`);
  }
  assert.ok(/const fixes = \[\["settings", "unit"[^\]]*\], \["products", "unit"[^\]]*\], \["goods_order_items", "unit"/.test(SRC.ensureJs), "فهرست fixes در repairBrokenDefaults عوض شده؛ این آزمون و استثناها را به‌روز کنید");
};

exports["app_flags: جدول داخلیِ عمداً-خارج-از-schema.sql؛ سه تعریف یکسان و جدا از schema.sql"] = () => {
  const r = base();
  assert.ok(r.stats.runtimeTables.includes("app_flags"));
  assert.ok(!r.models.schema.has("app_flags"), "app_flags نباید در schema.sql باشد (اختلاف عمدی)");
  assert.ok(!keys(r).some((k) => k.endsWith("|app_flags|") || k.includes("|app_flags|")), "تعریف‌های app_flags ناهماهنگ‌اند");
  const n = (SRC.ensureJs.match(/CREATE TABLE IF NOT EXISTS app_flags/g) || []).length + (SRC.dedSummaryJs.match(/CREATE TABLE IF NOT EXISTS app_flags/g) || []).length;
  assert.strictEqual(n, 3, "تعداد تعریف‌های app_flags (ensureTables ×۲ + deductionSummary)");
};

exports["schema_migrations در schema.sql با TABLE_SQL در migrate.js یکی است"] = () => {
  assert.ok(!keys(base()).some((k) => k.includes("|schema_migrations|")), "ناهماهنگی schema_migrations");
};

exports["جدول‌ها: فقط-schema.sql دقیقاً همان فهرست مستند است و جدول فقط-ensureTables نداریم"] = () => {
  const r = base();
  assert.deepStrictEqual([...r.stats.schemaOnly].sort(), EX.schemaOnlyTables.map((x) => x.name).sort());
  assert.deepStrictEqual(r.stats.startupOnly, []);
  assert.ok(r.stats.schemaTables >= 40 && r.stats.startupTables >= 30, "تحلیل‌گر جدول‌های کافی را نخوانده (احتمال خرابی تجزیه)");
};

exports["Migrationها: فقط .js خودکار است؛ ۰۰۲ تا ۰۰۵ SQL تاریخی‌اند و ۰۰۶ خودکار"] = () => {
  const dir = path.join(C.ROOT, "migrations");
  const names = fs.readdirSync(dir);
  const sql = names.filter((n) => n.endsWith(".sql")).sort();
  assert.deepStrictEqual(sql, [...EX.historicalSql].sort(), "فایل .sql تازه یا حذف‌شده");
  const auto = listMigrations(dir);                       // فقط خواندن فهرست و checksum؛ هیچ Migrationی اجرا نمی‌شود
  const autoVersions = auto.map((m) => m.version);
  for (const v of ["002", "003", "004", "005"]) assert.ok(!autoVersions.includes(v), `Migration ${v} نباید خودکار باشد`);
  assert.ok(autoVersions.includes("006"), "Migration خودکار ۰۰۶ پیدا نشد");
  assert.deepStrictEqual(auto.map((m) => path.basename(m.file)).sort(), names.filter((n) => C.AUTO_MIGRATION_RE.test(n)).sort(), "الگوی فایل خودکار با migrate.js یکی نیست");
  assert.ok(base().stats.autoMigrations.includes("006_sync_and_session_indexes.js"));
};

exports["هیچ کدی در server فایل‌های migrations/*.sql را نمی‌خواند (فقط migrate.js پوشه را فهرست می‌کند)"] = () => {
  const dir = path.join(C.ROOT, "server");
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".js"))) {
    const text = fs.readFileSync(path.join(dir, f), "utf8");
    for (const m of text.matchAll(/readFileSync\s*\(([^)]*)\)/g)) {
      if (!/\.sql|migrations/.test(m[1])) continue;
      assert.ok(f === "setup-db.js" && /file/.test(m[1]), `${f} فایل SQL را می‌خواند: ${m[0]}`);   // setup-db.js فقط schema.sql را می‌خواند
    }
  }
  assert.ok(/schema\.sql/.test(fs.readFileSync(path.join(dir, "setup-db.js"), "utf8")));
};

exports["چکر هیچ اتصال دیتابیس یا اجرای SQL ندارد"] = () => {
  const strip = (t) => t.replace(/\/\/[^\n]*/g, "");
  const requires = (t) => [...strip(t).matchAll(/^[^\n]*\brequire\(\s*["']([^"']+)["']\s*\)/gm)].map((m) => m[1]);
  // کتابخانهٔ چکر: فقط fs و path (و فایل دادهٔ محلی استثناها برای گزارش خط‌فرمان)؛ هیچ ماژول دیتابیس/سرور
  const lib = fs.readFileSync(path.join(__dirname, "schemaConsistency.js"), "utf8");
  assert.deepStrictEqual(requires(lib).sort(), ["./schemaExceptions", "fs", "path"]);
  assert.ok(!/createPool|createConnection|\.query\(|runMigrations|ensureTables\(/.test(strip(lib).replace(/"[^"\n]*"|`[^`]*`|\/[^\/\n]+\/[gimsu]*/g, "")), "کد چکر نباید اتصال/اجرا داشته باشد");
  // خود این تست: فقط ماژول‌های مجاز؛ از server فقط migrate.js (برای listMigrations که فقط فهرست و checksum فایل‌هاست)
  const mine = fs.readFileSync(__filename, "utf8");
  assert.deepStrictEqual(requires(mine).sort(), ["./schemaConsistency", "./schemaExceptions", "../server/migrate", "assert", "fs", "path"].sort());
};

// ─────────────────────────────────────────────────────────── جهش‌ها: چکر باید اختلاف را واقعاً بگیرد
exports["جهش: تغییر نوع ستونِ وصلهٔ سازگاری ← COLUMN_DEF_MISMATCH با فایل/جدول/ستون"] = () => {
  const r = C.analyze(mutate("ensureJs", 'ADD COLUMN nav_order JSON NULL"', 'ADD COLUMN nav_order JSON NOT NULL"'), EX);
  const f = hasFinding(r, "COLUMN_DEF_MISMATCH|users|nav_order", "server/ensureTables.js");
  assert.ok(/users\.nav_order/.test(C.fmt(f)) && /JSON NOT NULL/.test(f.message) && /JSON NULL/.test(f.message), C.fmt(f));
};

exports["جهش: حذف گام سازگاری ستونِ ALTER‌شده در schema.sql ← COVERAGE_MISSING"] = () => {
  const r = C.analyze(mutate("ensureJs", 'await pool.query("ALTER TABLE users ADD COLUMN nav_order JSON NULL")', 'await pool.query("SELECT 1")'), EX);
  hasFinding(r, "COVERAGE_MISSING|users|nav_order", "schema.sql");
  hasFinding(r, "COLUMN_ONLY_IN_SCHEMA|users|nav_order", "schema.sql");
};

exports["جهش: ایندکس schema.sql با DDL راه‌اندازی فرق کند ← INDEX_DEF_MISMATCH"] = () => {
  const r = C.analyze(mutate("schemaSql", "idx_sess_expires (expires_at)", "idx_sess_expires (user_id)"), EX);
  const f = hasFinding(r, "INDEX_DEF_MISMATCH|user_sessions|idx_sess_expires");
  assert.ok(/user_sessions\.idx_sess_expires/.test(C.fmt(f)));
};

exports["جهش: ایندکس Migration ۰۰۶ با schema.sql فرق کند ← گزارش با نام فایل migrations/006…"] = () => {
  const r = C.analyze(mutate("migrations/006_sync_and_session_indexes.js", '"idx_people_updated", ["updated_at"]', '"idx_people_updated", ["created_at"]'), EX);
  const f = hasFinding(r, "INDEX_NAME_COLLISION|people|idx_people_updated", "migrations/006_sync_and_session_indexes.js");
  assert.ok(/INDEX\(created_at\)/.test(f.message) && /INDEX\(updated_at\)/.test(f.message), f.message);
};

exports["جهش: Migration خودکار با آرگومان غیر literal یا SQL خام ← ساختار پشتیبانی‌نشده (نه هم‌ارز)"] = () => {
  const r = C.analyze(mutate("migrations/006_sync_and_session_indexes.js", 'await h.addIndex("periods", "idx_periods_updated", ["updated_at"]);', 'await h.addIndex("periods", name, cols); await conn.query("DROP TABLE x");'), EX);
  const ev = C.evaluate(r, EX);
  const ids = ev.unexpectedUnsupported.map((u) => u.id).sort();
  assert.deepStrictEqual(ids, ["MIGRATION_ARGS", "MIGRATION_RAW_SQL"]);
};

exports["جهش: فایل .sql تازه در migrations/ ← MIGRATION_SQL_NOT_HISTORICAL (هرگز اجرا نمی‌شود)"] = () => {
  const s = { ...SRC, migrationFiles: [...SRC.migrationFiles, { name: "007_new_thing.sql", text: "ALTER TABLE users ADD COLUMN x INT;" }] };
  hasFinding(C.analyze(s, EX), "MIGRATION_SQL_NOT_HISTORICAL||007_new_thing.sql", "migrations/007_new_thing.sql");
};

exports["جهش: فایل ناشناخته در migrations/ ← MIGRATION_FILE_UNKNOWN"] = () => {
  const s = { ...SRC, migrationFiles: [...SRC.migrationFiles, { name: "007_new_thing.txt", text: "x" }] };
  hasFinding(C.analyze(s, EX), "MIGRATION_FILE_UNKNOWN||007_new_thing.txt");
};

exports["جهش: SQL تاریخی با schema.sql نمی‌خواند ← HISTORICAL_DRIFT (زیرمجموعه، نه اسنپ‌شات)"] = () => {
  const r = C.analyze(mutate("migrations/005_payroll_closings.sql", "note VARCHAR(255)", "note VARCHAR(200)"), EX);
  hasFinding(r, "HISTORICAL_DRIFT|payroll_closings|note", "migrations/005_payroll_closings.sql");
};

exports["اثر تجمعی تاریخی: ستون‌های ۰۰۲←۰۰۴ روی loan_queue و ۰۰۳ روی personnel در schema.sql هستند (بدون اختلاف)"] = () => {
  const bad = base().findings.filter((f) => f.code.startsWith("HISTORICAL"));
  assert.deepStrictEqual(bad.map(C.fmt), []);
  const m = base().models.schema;
  assert.ok(m.get("personnel").columns.has("notes") && m.get("loan_queue").columns.has("loan_number") && m.get("payroll_closings").indexes.has("uq_closing_ym"));
};

exports["جهش: جدول فقط در schema.sql ← TABLE_ONLY_IN_SCHEMA؛ جدول فقط در ensureTables ← TABLE_ONLY_IN_STARTUP"] = () => {
  const a = C.analyze({ ...SRC, schemaSql: SRC.schemaSql + "\nCREATE TABLE IF NOT EXISTS zz_extra (id INT UNSIGNED PRIMARY KEY) ENGINE=InnoDB;\n" }, EX);
  hasFinding(a, "TABLE_ONLY_IN_SCHEMA|zz_extra|", "schema.sql");
  const b = C.analyze(mutate("schemaSql", "CREATE TABLE IF NOT EXISTS payroll_closings (", "CREATE TABLE IF NOT EXISTS payroll_closings_x ("), EX);
  hasFinding(b, "TABLE_ONLY_IN_STARTUP|payroll_closings|", "server/ensureTables.js");
};

exports["جهش: تعریف app_flags ناهماهنگ ← RUNTIME_TABLE_MISMATCH؛ بدون ثبت مستند ← RUNTIME_TABLE_UNDOCUMENTED"] = () => {
  const r = C.analyze(mutate("dedSummaryJs", "v VARCHAR(40) NOT NULL DEFAULT ''", "v VARCHAR(41) NOT NULL DEFAULT ''"), EX);
  hasFinding(r, "RUNTIME_TABLE_MISMATCH|app_flags|");
  const r2 = C.analyze(SRC, { ...EX, runtimeTables: [] });
  hasFinding(r2, "RUNTIME_TABLE_UNDOCUMENTED|app_flags|");
};

exports["استثنای عمدی دقیق است: اگر مقدار پیش‌فرض چیز دیگری باشد، اختلاف است؛ استثنای بی‌استفاده کهنه گزارش می‌شود"] = () => {
  const ex = { ...EX, persianDefaults: [{ ...EX.persianDefaults[0], startup: "'قطعه'" }, EX.persianDefaults[1]] };
  const r = C.analyze(SRC, ex);
  hasFinding(r, "COLUMN_DEF_MISMATCH|products|unit", "server/ensureTables.js");
  assert.deepStrictEqual(C.evaluate(r, ex).staleIntentional, ["persianDefault:products.unit"]);
  // اختلاف نوع (نه فقط پیش‌فرض) هرگز با استثنای پیش‌فرض پوشانده نمی‌شود
  const r2 = C.analyze(mutate("schemaSql", "  product_name VARCHAR(150) NOT NULL,\n  unit VARCHAR(30) NOT NULL DEFAULT '',\n  qty", "  product_name VARCHAR(150) NOT NULL,\n  unit VARCHAR(31) NOT NULL DEFAULT '',\n  qty"), EX);
  assert.ok(r2.findings.some((f) => f.code === "COLUMN_DEF_MISMATCH" && f.table === "goods_order_items" && f.object === "unit"), r2.findings.map(C.fmt).join("\n"));
};

exports["اختلاف شناخته‌شدهٔ اصلاح‌شده ← فهرست کهنه (staleDrift) و اختلاف جدید ← unexpected؛ ثبتِ دقیق آن را مجاز می‌کند"] = () => {
  const KEY = "INDEX_ONLY_IN_STARTUP|goods_orders|idx_go_date";
  const entry = { key: KEY, severity: "low", summary: "نمونهٔ آزمون" };
  const mutated = mutate("schemaSql", ",\n  INDEX idx_go_date (order_date, status)\n) ENGINE=InnoDB;", "\n) ENGINE=InnoDB;");
  const r = C.analyze(mutated, EX);
  assert.deepStrictEqual(C.evaluate(r, EX).unexpected.map((f) => f.key), [KEY], "اختلاف جدید باید unexpected باشد");
  const ex = { ...EX, knownDrift: [entry] };
  assert.deepStrictEqual(C.evaluate(r, ex).unexpected, [], "با ثبت دقیق، مجاز است");
  assert.deepStrictEqual(C.evaluate(r, ex).staleDrift, []);
  assert.deepStrictEqual(C.evaluate(C.analyze(SRC, ex), ex).staleDrift.map((k) => k.key), [KEY], "اصلاح‌شده ← ورودی کهنه");
};

exports["جهش: الگوی پویای ناشناخته در ensureTables.js و توکن ناشناخته در ستون ← پشتیبانی‌نشده (نه خاموش)"] = () => {
  const r = C.analyze({ ...SRC, ensureJs: SRC.ensureJs + "\nasync function zz(pool, zzz) { await pool.query(`ALTER TABLE products ADD COLUMN ${zzz} INT`); await pool.query(\"ALTER TABLE users ADD COLUMN q INT COMMENT 'x'\"); }\n" }, EX);
  const ids = C.evaluate(r, EX).unexpectedUnsupported.map((u) => u.id).sort();
  assert.deepStrictEqual(ids, ["COLUMN_TOKEN", "DYNAMIC_DDL"]);
};

exports["جهش: ADD COLUMN تکراری و MODIFY/DROP ناموجود در ترتیب schema.sql ← SQL_SEQUENCE"] = () => {
  const s = { ...SRC, schemaSql: SRC.schemaSql + "\nALTER TABLE users ADD COLUMN nav_order JSON NULL;\nALTER TABLE users MODIFY COLUMN no_such INT NULL;\nALTER TABLE no_such_table ADD COLUMN a INT;\n" };
  const r = C.analyze(s, EX);
  hasFinding(r, "SQL_SEQUENCE|users|nav_order", "schema.sql");
  hasFinding(r, "SQL_SEQUENCE|users|no_such");
  hasFinding(r, "SQL_SEQUENCE|no_such_table|");
};

exports["جهش: کلید خارجی/ایندکس به ستون یا جدول ناموجود ← REF_*_MISSING"] = () => {
  const s = { ...SRC, schemaSql: SRC.schemaSql + "\nCREATE TABLE IF NOT EXISTS zz_t (id INT UNSIGNED PRIMARY KEY, a INT NULL, INDEX idx_zz (nope), CONSTRAINT fk_zz FOREIGN KEY (a) REFERENCES nope_table(id)) ENGINE=InnoDB;\n" };
  const r = C.analyze(s, EX);
  hasFinding(r, "REF_COLUMN_MISSING|zz_t|idx_zz", "schema.sql");
  hasFinding(r, "REF_TABLE_MISSING|zz_t|fk_zz", "schema.sql");
};

// ─────────────────────────────────────────────────────────── تجزیه‌گرها
exports["blankSqlComments: طول و خط‌ها حفظ می‌شود و «--» داخل رشته دست نمی‌خورد"] = () => {
  const s = "a -- c 'x\nb 'q -- r' /* m\nn */ d;";
  const o = C.blankSqlComments(s);
  assert.strictEqual(o.length, s.length);
  assert.strictEqual(o.split("\n").length, s.split("\n").length);
  assert.ok(o.includes("'q -- r'") && !o.includes("c 'x") && !o.includes("m"));
};

exports["parseColumnDef: نرمال‌سازی نوع/پیش‌فرض/null و توکن ناشناخته"] = () => {
  const P = C.parseColumnDef;
  assert.strictEqual(P("VARCHAR(255) NOT NULL DEFAULT ''").sig, "VARCHAR(255) NOT NULL DEFAULT ''");
  assert.strictEqual(P("DECIMAL(5,2) NOT NULL DEFAULT 4").sig, P("decimal( 5, 2 ) not null default 4.00").sig);
  assert.strictEqual(P("JSON NULL").sig, P("JSON").sig);
  const pk = P("INT UNSIGNED AUTO_INCREMENT PRIMARY KEY");
  assert.ok(pk.pk && !pk.nullable && pk.ai && pk.type === "INT UNSIGNED");
  assert.ok(/ON UPDATE CURRENT_TIMESTAMP$/.test(P("TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP").sig));
  assert.strictEqual(P("ENUM('a,b', 'c') NOT NULL DEFAULT 'a'").type, "ENUM('a,b','c')");
  assert.deepStrictEqual(P("INT NULL COMMENT 'x'").unsupported, ["COMMENT"]);
  assert.notStrictEqual(P("VARCHAR(30) NOT NULL").sig, P("VARCHAR(31) NOT NULL").sig);
  assert.notStrictEqual(P("INT NULL").sig, P("INT NOT NULL").sig);
  assert.notStrictEqual(P("INT UNSIGNED NULL").sig, P("INT NULL").sig);
};

exports["splitTop / parseCreateTable / parseAlter: ویرگول داخل پرانتز و رشته، چند spec در یک ALTER"] = () => {
  assert.deepStrictEqual(C.splitTop("a DECIMAL(18,0), b ENUM('x,y','z'), c INT"), ["a DECIMAL(18,0)", "b ENUM('x,y','z')", "c INT"]);
  const ctxLike = { }; // پارس مستقل از Ctx خارجی: از analyze استفاده می‌کنیم
  const r = C.analyze({ ...SRC, schemaSql: SRC.schemaSql + "\nCREATE TABLE IF NOT EXISTS zz_p (id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, k VARCHAR(5) NOT NULL UNIQUE, v DECIMAL(18,0) NOT NULL DEFAULT 0, UNIQUE KEY uq_zz (k, v)) ENGINE=InnoDB;\nALTER TABLE zz_p ADD COLUMN a INT NULL, ADD COLUMN b INT NULL, ADD INDEX idx_zz_a (a);\n" }, EX);
  const t = r.models.schema.get("zz_p");
  assert.deepStrictEqual([...t.columns.keys()], ["id", "k", "v", "a", "b"]);
  assert.deepStrictEqual([...t.indexes.keys()].sort(), ["idx_zz_a", "k", "uq_zz"]);   // UNIQUE درون‌خطی = ایندکس هم‌نامِ ستون
  assert.deepStrictEqual(t.pk, ["id"]);
  void ctxLike;
};

exports["scanJsStrings: قالب تو‌در‌تو، توضیحات و رشته‌های تک‌نقل‌قولی درست رد می‌شوند"] = () => {
  const src = "// \"no\"\nconst a = 'x\"y'; /* `no` */ const b = \"ALTER TABLE t ADD COLUMN c INT\"; const c = `a ${[1].map((x) => `n${x}`).join(\",\")} b`;";
  const out = C.scanJsStrings(src).map((s) => s.value);
  assert.deepStrictEqual(out, ["ALTER TABLE t ADD COLUMN c INT", "a ${[1].map((x) => `n${x}`).join(\",\")} b"]);
};
