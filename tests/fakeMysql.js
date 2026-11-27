"use strict";
// موتور ساختگیِ درون‌حافظه‌ای برای آزمون نصب schema.sql — بدون MySQL و بدون هیچ اتصال.
// فقط زیرمجموعهٔ SQL را اجرا می‌کند که schema.sql واقعاً به کار می‌برد: CREATE TABLE IF NOT EXISTS، ALTER TABLE، CREATE INDEX،
// INSERT IGNORE، USE/SET NAMES/CREATE DATABASE، و الگوی محافظ  SET @v = IF((SELECT COUNT(*) FROM information_schema.COLUMNS …) = 0, 'sql', 'DO 0')
// + PREPARE/EXECUTE/DEALLOCATE. هر چیز دیگر با خطای «FAKE_UNSUPPORTED» رد می‌شود (آزمون بی‌صدا سبز نمی‌ماند).
// خطاهای MySQL با errno/code واقعی شبیه‌سازی می‌شوند: 1060 ستون تکراری، 1146 جدول ناموجود، 1054 ستون ناموجود، 1064 خطای نحوی،
// 1142 نبود دسترسی، 1061 ایندکس تکراری، 1243 PREPARE ناشناخته، 1824 جدول والد کلید خارجی ناموجود.
// هشدار صریح: این یک شبیه‌ساز است، نه MySQL؛ رفتار واقعی MySQL 8 را ثابت نمی‌کند (نک. PLAN.md، بند ۵۵).
const C = require("./schemaConsistency");

class MysqlError extends Error {
  constructor(errno, code, msg) { super(msg); this.errno = errno; this.code = code; this.sqlMessage = msg; }
}
const E = {
  dupField: (c) => new MysqlError(1060, "ER_DUP_FIELDNAME", `Duplicate column name '${c}'`),
  noTable: (t) => new MysqlError(1146, "ER_NO_SUCH_TABLE", `Table '${t}' doesn't exist`),
  badField: (c) => new MysqlError(1054, "ER_BAD_FIELD_ERROR", `Unknown column '${c}'`),
  parse: (m) => new MysqlError(1064, "ER_PARSE_ERROR", `You have an error in your SQL syntax near '${String(m).slice(0, 60)}'`),
  denied: (op, t) => new MysqlError(1142, "ER_TABLEACCESS_DENIED_ERROR", `${op} command denied to user for table '${t}'`),
  dupKey: (k) => new MysqlError(1061, "ER_DUP_KEYNAME", `Duplicate key name '${k}'`),
  noStmt: (n) => new MysqlError(1243, "ER_UNKNOWN_STMT_HANDLER", `Unknown prepared statement handler (${n}) given to EXECUTE`),
  noParent: (t) => new MysqlError(1824, "ER_FK_CANNOT_OPEN_PARENT", `Failed to open the referenced table '${t}'`),
  noFk: (n) => new MysqlError(1091, "ER_CANT_DROP_FIELD_OR_KEY", `Can't DROP '${n}'; check that column/key exists`),
};
const norm = (t) => t.replace(/\s+/g, " ").trim();
const idxSig = (i) => `${i.kind}(${i.cols.join(",")})`;

class FakeMysql {
  // opts.deny: مجموعه‌ای از "ALTER" | "CREATE" | "INSERT" که با خطای نبود دسترسی رد می‌شوند
  constructor(opts = {}) {
    this.tables = new Map();
    this.dbSelected = false;
    this.vars = new Map();
    this.prepared = new Map();
    this.deny = new Set(opts.deny || []);
    this.log = [];                      // {kind, table?, column?}
    this.statements = 0;
  }

  // ----- حالت (برای مقایسه و برای استفاده در فرایند فرزند)
  snapshot() {
    const out = {};
    for (const [n, t] of [...this.tables].sort()) {
      out[n] = {
        columns: Object.fromEntries([...t.columns].sort().map(([k, c]) => [k, c.sig])),
        indexes: Object.fromEntries([...t.indexes].sort().map(([k, i]) => [k, idxSig(i)])),
        fks: Object.fromEntries([...t.fks].sort().map(([k, f]) => [k, { cols: f.cols, refTable: f.refTable, refCols: f.refCols, onDelete: f.onDelete, onUpdate: f.onUpdate }])),
        pk: t.pk, rows: t.rows || 0,
      };
    }
    return out;
  }
  static fromSnapshot(snap, opts) {
    const f = new FakeMysql(opts);
    for (const [n, t] of Object.entries(snap)) {
      const tbl = { name: n, columns: new Map(), indexes: new Map(), fks: new Map(), pk: t.pk, rows: t.rows || 0 };
      for (const [c, sig] of Object.entries(t.columns)) tbl.columns.set(c, { name: c, sig, def: C.parseColumnDef(sig) });
      for (const [i, sig] of Object.entries(t.indexes)) { const m = /^(\w+)\((.*)\)$/.exec(sig); tbl.indexes.set(i, { name: i, kind: m[1], cols: m[2].split(",") }); }
      for (const [k, v] of Object.entries(t.fks)) tbl.fks.set(k, { name: k, ...v });
      f.tables.set(n, tbl);
    }
    return f;
  }
  addRows(table, n = 1) { this.tables.get(table).rows = (this.tables.get(table).rows || 0) + n; }

  // ----- اجرای یک بستهٔ چندجمله‌ای (مثل conn.query با multipleStatements)؛ با اولین خطا متوقف می‌شود
  exec(sql) {
    for (const st of C.splitStatements(C.blankSqlComments(sql))) { this.statements++; this.one(norm(st.text), st.text); }
  }

  one(t, raw) {
    let m;
    if (/^(CREATE DATABASE|SET NAMES)\b/i.test(t)) return;
    if (/^USE\b/i.test(t)) { this.dbSelected = true; return; }
    if (/^DO 0$/i.test(t)) { this.log.push({ kind: "NOOP" }); return; }
    if (/^INSERT IGNORE INTO (\w+)/i.test(t)) { const tb = /^INSERT IGNORE INTO (\w+)/i.exec(t)[1]; if (this.deny.has("INSERT")) throw E.denied("INSERT", tb); if (!this.tables.has(tb)) throw E.noTable(tb); return; }
    if (/^CREATE TABLE\b/i.test(t)) return this.createTable(raw);
    if (/^ALTER TABLE\b/i.test(t)) return this.alter(raw);
    if ((m = /^CREATE (UNIQUE )?INDEX (\w+) ON (\w+) \((.*)\)$/i.exec(t))) {
      if (this.deny.has("ALTER")) throw E.denied("INDEX", m[3]);
      const tb = this.tables.get(m[3]); if (!tb) throw E.noTable(m[3]);
      if (tb.indexes.has(m[2])) throw E.dupKey(m[2]);
      tb.indexes.set(m[2], { name: m[2], kind: m[1] ? "UNIQUE" : "INDEX", cols: m[4].split(",").map((x) => x.trim()) });
      this.log.push({ kind: "CREATE_INDEX", table: m[3], index: m[2] }); return;
    }
    if (/^SET @/i.test(t)) return this.setVar(t);
    if ((m = /^PREPARE (\w+) FROM @(\w+)$/i.exec(t))) {
      const text = this.vars.get(m[2]);
      if (typeof text !== "string") throw E.parse("@" + m[2]);
      this.checkParseable(text);
      this.prepared.set(m[1], text); return;
    }
    if ((m = /^EXECUTE (\w+)$/i.exec(t))) {
      if (!this.prepared.has(m[1])) throw E.noStmt(m[1]);
      return this.one(norm(this.prepared.get(m[1])), this.prepared.get(m[1]));
    }
    if ((m = /^DEALLOCATE PREPARE (\w+)$/i.exec(t))) { if (!this.prepared.delete(m[1])) throw E.noStmt(m[1]); return; }
    throw new Error("FAKE_UNSUPPORTED: " + t.slice(0, 120));
  }

  // نحو متن آمادهشده (PREPARE خطای نحوی را همان‌جا می‌دهد)
  checkParseable(text) {
    const t = norm(text);
    if (/^DO 0$/i.test(t)) return;
    if (/^ALTER TABLE\b/i.test(t)) { const ctx = new C.Ctx(); const a = C.parseAlter(text, { file: "prepared", line: 1 }, ctx); if (!a || ctx.unsupported.length) throw E.parse(text); return; }
    throw new Error("FAKE_UNSUPPORTED prepared: " + t.slice(0, 120));
  }

  setVar(t) {
    const m = /^SET @(\w+) = IF\( ?\(SELECT COUNT\(\*\) FROM information_schema\.COLUMNS WHERE TABLE_SCHEMA = DATABASE\(\) AND TABLE_NAME = '(\w+)' AND COLUMN_NAME = '(\w+)'\) = 0, '((?:[^']|'')*)', '((?:[^']|'')*)' ?\)$/i.exec(t);
    if (!m) throw new Error("FAKE_UNSUPPORTED SET: " + t.slice(0, 120));
    const tb = this.tables.get(m[2]);
    const count = this.dbSelected && tb && tb.columns.has(m[3]) ? 1 : 0;
    this.vars.set(m[1], (count === 0 ? m[4] : m[5]).replace(/''/g, "'"));
  }

  createTable(raw) {
    const ctx = new C.Ctx();
    const tbl = C.parseCreateTable(raw.trim(), { file: "fake", line: 1 }, ctx);
    if (!tbl || ctx.unsupported.length) throw E.parse(raw);
    if (this.deny.has("CREATE")) throw E.denied("CREATE", tbl.name);
    if (this.tables.has(tbl.name)) { this.log.push({ kind: "CREATE_SKIPPED", table: tbl.name }); return; }
    for (const f of tbl.fks.values()) if (f.refTable !== tbl.name && !this.tables.has(f.refTable)) throw E.noParent(f.refTable);
    tbl.rows = 0;
    this.tables.set(tbl.name, tbl);
    this.log.push({ kind: "CREATE", table: tbl.name });
  }

  alter(raw) {
    const ctx = new C.Ctx();
    const alt = C.parseAlter(raw.trim(), { file: "fake", line: 1 }, ctx);
    if (!alt || ctx.unsupported.length) throw E.parse(raw);
    if (this.deny.has("ALTER")) throw E.denied("ALTER", alt.table);
    const tbl = this.tables.get(alt.table);
    if (!tbl) throw E.noTable(alt.table);
    // یک ALTER چندبخشی اتمیک است: ابتدا روی نسخهٔ کپی اجرا می‌شود و فقط در صورت موفقیت کامل اعمال می‌گردد
    const work = { columns: new Map(tbl.columns), indexes: new Map(tbl.indexes), fks: new Map(tbl.fks), pk: tbl.pk };
    for (const s of alt.specs) {
      if (s.op === "addColumn") {
        if (work.columns.has(s.name)) throw E.dupField(s.name);
        work.columns.set(s.name, { name: s.name, sig: s.def.sig, def: s.def });
        if (s.def.unique) work.indexes.set(s.name, { name: s.name, kind: "UNIQUE", cols: [s.name] });
        this.log.push({ kind: "ALTER_ADD_COLUMN", table: alt.table, column: s.name });
      } else if (s.op === "modifyColumn") {
        if (!work.columns.has(s.name)) throw E.badField(s.name);
        work.columns.set(s.name, { name: s.name, sig: s.def.sig, def: s.def });
        this.log.push({ kind: "ALTER_MODIFY_COLUMN", table: alt.table, column: s.name });
      } else if (s.op === "addIndex") {
        if (work.indexes.has(s.name)) throw E.dupKey(s.name);
        work.indexes.set(s.name, { name: s.name, kind: s.kind, cols: s.cols });
      } else if (s.op === "addFk") { work.fks.set(s.name, { name: s.name, ...s.fk }); }
      else if (s.op === "dropFk") { if (!work.fks.has(s.name)) throw E.noFk(s.name); work.fks.delete(s.name); }
      else if (s.op === "addPk") work.pk = s.cols;
      else if (s.op === "dropPk") work.pk = null;
    }
    tbl.columns = work.columns; tbl.indexes = work.indexes; tbl.fks = work.fks; tbl.pk = work.pk;
  }
}

module.exports = { FakeMysql, MysqlError };
