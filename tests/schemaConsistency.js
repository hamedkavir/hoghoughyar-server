"use strict";
// بند ۵۴ (v126): بررسی ایستای هماهنگی ساختار پایگاه‌داده — بدون MySQL، بدون اتصال، بدون اجرای هیچ SQL.
//
// منابع (فقط خوانده و تحلیل متنی می‌شوند):
//   schema.sql              ← نصب تازه (CREATE TABLE + ALTERهای پشت‌سرهم)
//   server/ensureTables.js  ← هر بار راه‌اندازی: آرایهٔ DDL (CREATE IF NOT EXISTS) + ALTERهای سازگاری مشروط + ensureIndexes
//   server/app.js           ← ensureSchema: ستون personnel.notes برای نصب‌های قدیمی
//   server/deductionSummary.js، server/migrate.js ← فقط جدول‌های زمان اجرا (app_flags، schema_migrations)
//   migrations/NNN_*.js     ← Migration خودکار (فعلاً ۰۰۶): فراخوانی‌های h.addColumn / h.addIndex
//   migrations/00N_*.sql    ← تاریخی/دستی (۰۰۲ تا ۰۰۵): هرگز اجرا نمی‌شوند؛ فقط به‌صورت متن خوانده می‌شوند
//
// مدل مقایسه (نه «هر فایل = اسنپ‌شات کامل»):
//   effS  = schema.sql با اعمال ترتیبیِ CREATE و ALTERها                      (نصب تازه)
//   effE  = DDL در ensureTables.js + وصله‌های سازگاری (app.js، ensureTables، Migration خودکار) به ترتیب اجرای سرور
//   جدول‌هایی که ensureTables.js نمی‌سازد (فقط schema.sql) ← وصله‌ها مستقیماً با effS مقایسه می‌شوند
//   فایل‌های .sql تاریخی ← اثر تجمعی ۰۰۲←۰۰۴ ساخته می‌شود و «هر چه ساخته/اضافه کرده هنوز در effS هست» سنجیده می‌شود (زیرمجموعه، نه برابری)
//
// مقایسه نمی‌شوند (صریحاً): ترتیب ستون‌ها (FIRST/AFTER)، charset/collation جدول، مقدار AUTO_INCREMENT،
// توضیحات ستون، دادهٔ INSERT/UPDATE. ساختارهای ناشناخته بی‌صدا هم‌ارز فرض نمی‌شوند: در result.unsupported می‌آیند.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const AUTO_MIGRATION_RE = /^(\d{3,})_([A-Za-z0-9_-]+)\.js$/;   // همان الگوی server/migrate.js
const HISTORICAL_SQL_RE = /^(\d{3,})_([A-Za-z0-9_-]+)\.sql$/;

// ------------------------------------------------------------------ ابزار متنی
const lineOf = (text, off) => { let n = 1; for (let i = 0; i < off && i < text.length; i++) if (text.charCodeAt(i) === 10) n++; return n; };

// توضیحات SQL (-- و /* */) را با فاصله جایگزین می‌کند؛ طول و شمارهٔ خط‌ها سالم می‌ماند. رشته‌های '…' رعایت می‌شوند.
function blankSqlComments(sql) {
  let out = "", i = 0, inStr = false;
  while (i < sql.length) {
    const c = sql[i], d = sql[i + 1];
    if (inStr) {
      out += c;
      if (c === "'" && d === "'") { out += d; i += 2; continue; }
      if (c === "'") inStr = false;
      i++; continue;
    }
    if (c === "'") { inStr = true; out += c; i++; continue; }
    if (c === "-" && d === "-" && (sql[i + 2] === " " || sql[i + 2] === "\t" || sql[i + 2] === "\n" || sql[i + 2] === "\r" || i + 2 >= sql.length)) {
      while (i < sql.length && sql[i] !== "\n") { out += " "; i++; }
      continue;
    }
    if (c === "/" && d === "*") {
      const end = sql.indexOf("*/", i + 2);
      const stop = end < 0 ? sql.length : end + 2;
      for (; i < stop; i++) out += sql[i] === "\n" ? "\n" : " ";
      continue;
    }
    out += c; i++;
  }
  return out;
}

// تقسیم دستورها روی «;» بیرون از رشته/بک‌تیک
function splitStatements(sql) {
  const out = [];
  let i = 0, start = 0, inStr = false, inBt = false;
  const push = (end) => {
    const raw = sql.slice(start, end);
    const t = raw.trim();
    if (t) out.push({ text: t, start: start + (raw.length - raw.trimStart().length) });
  };
  while (i < sql.length) {
    const c = sql[i];
    if (inStr) { if (c === "'" && sql[i + 1] === "'") { i += 2; continue; } if (c === "'") inStr = false; i++; continue; }
    if (inBt) { if (c === "`") inBt = false; i++; continue; }
    if (c === "'") inStr = true;
    else if (c === "`") inBt = true;
    else if (c === ";") { push(i); start = i + 1; }
    i++;
  }
  push(sql.length);
  return out;
}

// تقسیم روی ویرگول سطح صفر (بیرون از پرانتز و رشته)
function splitTop(s) {
  const out = [];
  let depth = 0, inStr = false, cur = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) { cur += c; if (c === "'" && s[i + 1] === "'") { cur += s[++i]; } else if (c === "'") inStr = false; continue; }
    if (c === "'") { inStr = true; cur += c; continue; }
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (c === "," && depth === 0) { out.push(cur.trim()); cur = ""; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

// اندیس پرانتز بسته‌کنندهٔ متناظر با پرانتز باز در idx
function matchParen(s, idx) {
  let depth = 0, inStr = false;
  for (let i = idx; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (c === "'" && s[i + 1] === "'") { i++; continue; } if (c === "'") inStr = false; continue; }
    if (c === "'") { inStr = true; continue; }
    if (c === "(") depth++;
    if (c === ")") { depth--; if (depth === 0) return i; }
  }
  return -1;
}

const unq = (s) => String(s).trim().replace(/^`|`$/g, "");
const colList = (s) => splitTop(s).map((x) => unq(x).replace(/\s+/g, ""));

// ------------------------------------------------------------------ تعریف ستون
function parseColumnDef(rest) {
  const s0 = rest.trim();
  const m = /^([A-Za-z]+)\s*(?:\(((?:[^()']|'(?:[^']|'')*')*)\))?\s*(UNSIGNED\b)?/i.exec(s0);
  const col = { type: "", nullable: true, def: undefined, ai: false, onUpdate: false, pk: false, unique: false, unsupported: [] };
  if (!m) { col.unsupported.push(s0.slice(0, 30)); return col; }
  let t = m[1].toUpperCase();
  if (m[2] != null) {
    t += /^(ENUM|SET)$/.test(t) ? "(" + splitTop(m[2]).join(",") + ")" : "(" + m[2].replace(/\s+/g, "") + ")";
  }
  if (m[3]) t += " UNSIGNED";
  col.type = t;
  let rem = s0.slice(m[0].length).trim();
  const rules = [
    [/^NOT\s+NULL\b/i, () => { col.nullable = false; }],
    [/^NULL\b/i, () => { col.nullable = true; }],
    [/^DEFAULT\s+('(?:[^']|'')*'|-?\d+(?:\.\d+)?|CURRENT_TIMESTAMP(?:\(\d*\))?|NULL\b)/i, (x) => {
      let v = x[1];
      if (/^-?\d/.test(v)) v = String(Number(v));
      else if (/^(CURRENT_TIMESTAMP|NULL)/i.test(v)) v = v.toUpperCase();
      col.def = v;
    }],
    [/^AUTO_INCREMENT\b/i, () => { col.ai = true; }],
    [/^PRIMARY\s+KEY\b/i, () => { col.pk = true; }],
    [/^UNIQUE(?:\s+KEY)?\b/i, () => { col.unique = true; }],
    [/^ON\s+UPDATE\s+CURRENT_TIMESTAMP(?:\(\d*\))?/i, () => { col.onUpdate = true; }],
    [/^FIRST\b/i, () => {}],
    [/^AFTER\s+`?\w+`?/i, () => {}],
  ];
  while (rem) {
    let hit = false;
    for (const [re, fn] of rules) {
      const x = re.exec(rem);
      if (x) { fn(x); rem = rem.slice(x[0].length).trim(); hit = true; break; }
    }
    if (!hit) { col.unsupported.push(rem.split(/\s+/)[0]); break; }
  }
  if (col.pk) col.nullable = false;
  if (col.nullable && col.def === undefined) col.def = "NULL";
  col.sig = col.type + (col.nullable ? " NULL" : " NOT NULL")
    + (col.def !== undefined && col.def !== "NULL" ? " DEFAULT " + col.def : "")
    + (col.ai ? " AUTO_INCREMENT" : "") + (col.onUpdate ? " ON UPDATE CURRENT_TIMESTAMP" : "");
  return col;
}

// ------------------------------------------------------------------ مدل جدول
const newTable = (name, src) => ({ name, src, columns: new Map(), indexes: new Map(), fks: new Map(), checks: new Map(), pk: null, pkSrc: null, engine: null });
const idxSig = (i) => `${i.kind}(${i.cols.join(",")})`;
const fkSig = (f) => `(${f.cols.join(",")}) -> ${f.refTable}(${f.refCols.join(",")}) ON DELETE ${f.onDelete} ON UPDATE ${f.onUpdate}`;
const normCheck = (e) => e.replace(/\s+/g, " ").trim().toLowerCase();
const where = (src) => `${src.file}:${src.line}`;

class Ctx {
  constructor() { this.findings = []; this.unsupported = []; }
  find(code, src, table, object, message) {
    this.findings.push({ code, file: src.file, line: src.line, table: table || "", object: object || "", message, key: `${code}|${table || ""}|${object || ""}` });
  }
  unsup(src, id, detail) {
    const d = String(detail).replace(/\s+/g, " ").trim().slice(0, 70);
    this.unsupported.push({ file: src.file, line: src.line, id, detail: d, key: `${src.file}|${id}|${d}` });
  }
}

function parseFkTail(tail) {
  const out = { onDelete: "RESTRICT", onUpdate: "RESTRICT", bad: "" };
  let t = tail.trim();
  while (t) {
    const m = /^ON\s+(DELETE|UPDATE)\s+(CASCADE|SET\s+NULL|SET\s+DEFAULT|RESTRICT|NO\s+ACTION)\b/i.exec(t);
    if (!m) { out.bad = t.split(/\s+/)[0]; break; }
    out["on" + m[1][0].toUpperCase() + m[1].slice(1).toLowerCase()] = m[2].toUpperCase().replace(/\s+/g, " ");
    t = t.slice(m[0].length).trim();
  }
  return out;
}

// یک عنصر داخل بدنهٔ CREATE TABLE یا یک spec از ALTER ← ساختار میانی
function parseElement(el, src, ctx, table) {
  let m;
  if ((m = /^PRIMARY\s+KEY\s*\(([\s\S]*)\)$/i.exec(el))) return { op: "pk", cols: colList(m[1]) };
  if ((m = /^(UNIQUE\s+)?(?:KEY|INDEX)\s+`?(\w+)`?\s*\(([\s\S]*)\)$/i.exec(el))) return { op: "index", name: m[2], kind: m[1] ? "UNIQUE" : "INDEX", cols: colList(m[3]) };
  if ((m = /^CONSTRAINT\s+`?(\w+)`?\s+FOREIGN\s+KEY\s*\(([\s\S]*?)\)\s*REFERENCES\s+`?(\w+)`?\s*\(([\s\S]*?)\)([\s\S]*)$/i.exec(el))) {
    const tail = parseFkTail(m[5]);
    if (tail.bad) ctx.unsup(src, "FK_TAIL", `${table}.${m[1]}: ${tail.bad}`);
    return { op: "fk", name: m[1], fk: { cols: colList(m[2]), refTable: unq(m[3]), refCols: colList(m[4]), onDelete: tail.onDelete, onUpdate: tail.onUpdate } };
  }
  if ((m = /^(?:CONSTRAINT\s+`?(\w+)`?\s+)?CHECK\s*\(([\s\S]*)\)$/i.exec(el))) return { op: "check", name: m[1] || "", expr: normCheck(m[2]) };
  if (/^(FOREIGN\s+KEY|UNIQUE|CONSTRAINT|FULLTEXT|SPATIAL|KEY|INDEX)\b/i.test(el)) { ctx.unsup(src, "ELEMENT", `${table}: ${el}`); return { op: "skip" }; }
  if ((m = /^`?(\w+)`?\s+([\s\S]+)$/.exec(el))) {
    const def = parseColumnDef(m[2]);
    for (const u of def.unsupported) ctx.unsup(src, "COLUMN_TOKEN", `${table}.${m[1]}: ${u}`);
    return { op: "column", name: m[1], def };
  }
  ctx.unsup(src, "ELEMENT", `${table}: ${el}`);
  return { op: "skip" };
}

function setColumn(tbl, name, def, src) {
  tbl.columns.set(name, { name, sig: def.sig, def, src });
  if (def.pk) { tbl.pk = [name]; tbl.pkSrc = src; }
  if (def.unique) tbl.indexes.set(name, { name, kind: "UNIQUE", cols: [name], src, implicit: true });
}

function addElement(tbl, e, src, ctx, strictDup) {
  if (e.op === "column") {
    if (tbl.columns.has(e.name) && strictDup) ctx.find("DUPLICATE_DEFINITION", src, tbl.name, e.name, `ستون ${e.name} دو بار تعریف شده است`);
    setColumn(tbl, e.name, e.def, src);
  } else if (e.op === "pk") { tbl.pk = e.cols; tbl.pkSrc = src; }
  else if (e.op === "index") {
    if (tbl.indexes.has(e.name) && strictDup) ctx.find("DUPLICATE_DEFINITION", src, tbl.name, e.name, `ایندکس ${e.name} دو بار تعریف شده است`);
    tbl.indexes.set(e.name, { name: e.name, kind: e.kind, cols: e.cols, src });
  } else if (e.op === "fk") tbl.fks.set(e.name, { ...e.fk, name: e.name, src });
  else if (e.op === "check") tbl.checks.set(e.name || "anon:" + e.expr, { name: e.name, expr: e.expr, src });
}

// «CREATE TABLE [IF NOT EXISTS] name (...) ENGINE=…» ← { name, table } یا null
function parseCreateTable(stmt, src, ctx) {
  const m = /^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?(\w+)`?\s*\(/i.exec(stmt);
  if (!m) return null;
  const open = m[0].length - 1, close = matchParen(stmt, open);
  if (close < 0) { ctx.unsup(src, "CREATE_TABLE", m[1] + ": پرانتز نامتوازن"); return null; }
  const tbl = newTable(m[1], src);
  for (const el of splitTop(stmt.slice(open + 1, close))) {
    const e = parseElement(el, src, ctx, tbl.name);
    addElement(tbl, e, src, ctx, true);
  }
  let tail = stmt.slice(close + 1).trim();
  const eng = /ENGINE\s*=\s*(\w+)/i.exec(tail);
  if (eng) { tbl.engine = eng[1].toUpperCase(); tail = tail.replace(eng[0], "").trim(); }
  if (tail) ctx.unsup(src, "TABLE_OPTION", `${tbl.name}: ${tail}`);
  return tbl;
}

// «ALTER TABLE t spec, spec…» ← { table, specs }
function parseAlter(stmt, src, ctx) {
  const m = /^ALTER\s+TABLE\s+`?(\w+)`?\s+([\s\S]+)$/i.exec(stmt);
  if (!m) return null;
  const specs = [];
  for (const raw of splitTop(m[2])) {
    let x;
    if ((x = /^MODIFY\s+(?:COLUMN\s+)?`?(\w+)`?\s+([\s\S]+)$/i.exec(raw))) {
      const def = parseColumnDef(x[2]);
      for (const u of def.unsupported) ctx.unsup(src, "COLUMN_TOKEN", `${m[1]}.${x[1]}: ${u}`);
      specs.push({ op: "modifyColumn", name: x[1], def });
    } else if ((x = /^DROP\s+FOREIGN\s+KEY\s+`?(\w+)`?$/i.exec(raw))) specs.push({ op: "dropFk", name: x[1] });
    else if (/^DROP\s+PRIMARY\s+KEY$/i.test(raw)) specs.push({ op: "dropPk" });
    else if ((x = /^ADD\s+(PRIMARY\s+KEY[\s\S]*|(?:UNIQUE\s+)?(?:KEY|INDEX)\s[\s\S]*|CONSTRAINT\s[\s\S]*)$/i.exec(raw))) {
      const e = parseElement(x[1], src, ctx, m[1]);
      if (e.op === "pk") specs.push({ op: "addPk", cols: e.cols });
      else if (e.op === "index") specs.push({ op: "addIndex", name: e.name, kind: e.kind, cols: e.cols });
      else if (e.op === "fk") specs.push({ op: "addFk", name: e.name, fk: e.fk });
      else if (e.op !== "skip") ctx.unsup(src, "ALTER_SPEC", `${m[1]}: ${raw}`);
    } else if ((x = /^ADD\s+(?:COLUMN\s+)?`?(\w+)`?\s+([\s\S]+)$/i.exec(raw)) && !/^(CHECK|FOREIGN|FULLTEXT)$/i.test(x[1])) {
      const def = parseColumnDef(x[2]);
      for (const u of def.unsupported) ctx.unsup(src, "COLUMN_TOKEN", `${m[1]}.${x[1]}: ${u}`);
      specs.push({ op: "addColumn", name: x[1], def });
    } else ctx.unsup(src, "ALTER_SPEC", `${m[1]}: ${raw}`);
  }
  return { table: m[1], specs };
}

function parseCreateIndex(stmt) {
  const m = /^CREATE\s+(UNIQUE\s+)?INDEX\s+`?(\w+)`?\s+ON\s+`?(\w+)`?\s*\(([\s\S]*)\)$/i.exec(stmt);
  return m ? { table: m[3], name: m[2], kind: m[1] ? "UNIQUE" : "INDEX", cols: colList(m[4]) } : null;
}

// ------------------------------------------------------------------ اعمال دستورها (حالت دقیق = رفتار MySQL)
// mode "strict": ترتیب دستورها مثل اجرای واقعی؛ ADD COLUMN روی ستون موجود و … خطای SQL_SEQUENCE است
function applyAlterStrict(db, alt, src, ctx, code, altered) {
  const tbl = db.get(alt.table);
  if (!tbl) { ctx.find(code, src, alt.table, "", `ALTER TABLE روی جدولی که تا این دستور ساخته نشده است`); return; }
  for (const s of alt.specs) {
    if (s.op === "addColumn") {
      if (altered) { if (!altered.has(alt.table)) altered.set(alt.table, new Set()); altered.get(alt.table).add(s.name); }
      if (tbl.columns.has(s.name)) ctx.find(code, src, alt.table, s.name,
        `ADD COLUMN روی ستونی که قبلاً تعریف شده (${where(tbl.columns.get(s.name).src)}) — MySQL خطای ER_DUP_FIELDNAME (1060) می‌دهد و اجرای پشت‌سرهم متوقف می‌شود`);
      else setColumn(tbl, s.name, s.def, src);
    } else if (s.op === "modifyColumn") {
      if (!tbl.columns.has(s.name)) ctx.find(code, src, alt.table, s.name, "MODIFY روی ستون ناموجود");
      else setColumn(tbl, s.name, s.def, src);
    } else if (s.op === "dropFk") {
      if (!tbl.fks.has(s.name)) ctx.find(code, src, alt.table, s.name, "DROP FOREIGN KEY روی کلید ناموجود");
      else tbl.fks.delete(s.name);
    } else if (s.op === "dropPk") { tbl.pk = null; }
    else if (s.op === "addPk") { tbl.pk = s.cols; tbl.pkSrc = src; }
    else if (s.op === "addIndex") {
      if (tbl.indexes.has(s.name)) ctx.find(code, src, alt.table, s.name, "ADD INDEX با نامی که از قبل هست");
      else tbl.indexes.set(s.name, { name: s.name, kind: s.kind, cols: s.cols, src });
    } else if (s.op === "addFk") {
      if (tbl.fks.has(s.name)) ctx.find(code, src, alt.table, s.name, "ADD CONSTRAINT با نامی که از قبل هست");
      else tbl.fks.set(s.name, { ...s.fk, name: s.name, src });
    }
  }
}

// ------------------------------------------------------------------ schema.sql
const IGNORED_STMT = /^(CREATE\s+DATABASE|USE|SET\s+NAMES|INSERT\s+IGNORE\s+INTO\s+settings)\b/i;

// الگوی محافظ برای ALTER ... ADD COLUMN در schema.sql (بند ۵۵): فقط وقتی ستونِ دقیقاً همان جدول/ستون نباشد اجرا می‌شود
const GUARD_SET = /^SET @sql_guard = IF\( \(SELECT COUNT\(\*\) FROM information_schema\.COLUMNS WHERE TABLE_SCHEMA = DATABASE\(\) AND TABLE_NAME = '(\w+)' AND COLUMN_NAME = '(\w+)'\) = 0, '((?:[^']|'')*)', 'DO 0'\)$/i;
const GUARD_TAIL = ["PREPARE sql_guard_stmt FROM @sql_guard", "EXECUTE sql_guard_stmt", "DEALLOCATE PREPARE sql_guard_stmt"];
const squash = (t) => t.replace(/\s+/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").trim().replace(/\bIF\(\(/, "IF( (");

function applyGuarded(db, g, src, ctx, altered, stats) {
  const alt = parseAlter(g.alterText, src, ctx);
  const s0 = alt && alt.specs.length === 1 ? alt.specs[0] : null;
  if (!s0 || s0.op !== "addColumn" || alt.table !== g.table || s0.name !== g.column) {
    ctx.find("GUARD_MISMATCH", src, g.table, g.column, `شرط محافظ (${g.table}.${g.column}) با ALTER داخل آن یکی نیست یا ALTER فقط یک ADD COLUMN نیست`);
    return;
  }
  const tbl = db.get(g.table);
  if (!tbl) { ctx.find("SQL_SEQUENCE", src, g.table, g.column, "محافظ فقط ستون را می‌سنجد؛ جدول هنوز ساخته نشده و ALTER با ER_NO_SUCH_TABLE (1146) متوقف می‌شود"); return; }
  if (!altered.has(g.table)) altered.set(g.table, new Set());
  altered.get(g.table).add(g.column);
  const cur = tbl.columns.get(g.column);
  if (cur) {
    stats.guardedSkips++;
    if (cur.sig !== s0.def.sig) ctx.find("GUARD_DEF_MISMATCH", src, g.table, g.column,
      `ستون از قبل با «${cur.sig}» (${where(cur.src)}) تعریف شده ولی ALTER محافظ‌دار «${s0.def.sig}» می‌گوید؛ نصب تازه و نصب قدیمی به دو تعریف می‌رسند`);
  } else { stats.guardedRuns++; setColumn(tbl, g.column, s0.def, src); }
}

function loadSchemaSql(text, file, ctx) {
  const db = new Map(), altered = new Map(), nonAscii = [], stats = { guarded: 0, guardedRuns: 0, guardedSkips: 0 };
  const blank = blankSqlComments(text);
  const rerunUnsafe = [];
  const stmts = splitStatements(blank);
  for (let i = 0; i < stmts.length; i++) {
    const st = stmts[i];
    const src = { file, line: lineOf(text, st.start) };
    if (/[^\x00-\x7F]/.test(st.text)) nonAscii.push({ line: src.line, head: st.text.slice(0, 40) });
    if (IGNORED_STMT.test(st.text)) continue;
    if (/^SET\s+@sql_guard\b/i.test(st.text)) {
      const m = GUARD_SET.exec(squash(st.text));
      const tailOk = GUARD_TAIL.every((t, k) => stmts[i + 1 + k] && squash(stmts[i + 1 + k].text) === t);
      if (!m || !tailOk) { ctx.find("GUARD_MISMATCH", src, "", "line" + src.line, "بلوک محافظ با الگوی دقیق (SET @sql_guard … ؛ PREPARE ؛ EXECUTE ؛ DEALLOCATE PREPARE) نمی‌خواند"); continue; }
      i += GUARD_TAIL.length;
      stats.guarded++;
      applyGuarded(db, { table: m[1], column: m[2], alterText: m[3].replace(/''/g, "'") }, src, ctx, altered, stats);
      continue;
    }
    if (/^CREATE\s+TABLE\b/i.test(st.text)) {
      const t = parseCreateTable(st.text, src, ctx);
      if (!t) continue;
      if (db.has(t.name)) { ctx.find("DUPLICATE_DEFINITION", src, t.name, "", `جدول ${t.name} دوبار CREATE شده است`); continue; }
      db.set(t.name, t);
    } else if (/^ALTER\s+TABLE\b/i.test(st.text)) {
      const alt = parseAlter(st.text, src, ctx);
      if (!alt) continue;
      applyAlterStrict(db, alt, src, ctx, "SQL_SEQUENCE", altered);
      if (alt.specs.some((s) => s.op === "addColumn" || s.op === "addFk" || s.op === "addIndex" || s.op === "addPk")) rerunUnsafe.push({ src, table: alt.table, spec: alt.specs.find((s) => s.op.startsWith("add")) });
    } else if (/^CREATE\s+(UNIQUE\s+)?INDEX\b/i.test(st.text)) {
      const ci = parseCreateIndex(st.text);
      if (ci) applyAlterStrict(db, { table: ci.table, specs: [{ op: "addIndex", name: ci.name, kind: ci.kind, cols: ci.cols }] }, src, ctx, "SQL_SEQUENCE");
      else ctx.unsup(src, "STATEMENT", st.text);
    } else ctx.unsup(src, "STATEMENT", st.text);
  }
  return { db, altered, nonAscii, rerunUnsafe, stats };
}

// ------------------------------------------------------------------ اسکنر رشته‌های JavaScript (برای ensureTables.js و …)
function skipBraces(src, i) {            // i بعد از «${»
  let depth = 1;
  while (i < src.length && depth > 0) {
    const c = src[i];
    if (c === "'" || c === '"') { i = skipQuoted(src, i); continue; }
    if (c === "`") { i = skipTemplate(src, i); continue; }
    if (c === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && src[i + 1] === "*") { const e = src.indexOf("*/", i + 2); i = e < 0 ? src.length : e + 2; continue; }
    if (c === "{") depth++;
    if (c === "}") depth--;
    i++;
  }
  return i;
}
function skipQuoted(src, i) { const q = src[i]; i++; while (i < src.length && src[i] !== q) { if (src[i] === "\\") i++; i++; } return i + 1; }
function skipTemplate(src, i) {
  i++;
  while (i < src.length) {
    const c = src[i];
    if (c === "\\") { i += 2; continue; }
    if (c === "`") return i + 1;
    if (c === "$" && src[i + 1] === "{") { i = skipBraces(src, i + 2); continue; }
    i++;
  }
  return i;
}

// همهٔ رشته‌های "…" و `…` به ترتیب منبع (توضیحات // و /* */ رد می‌شوند)
function scanJsStrings(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && src[i + 1] === "*") { const e = src.indexOf("*/", i + 2); i = e < 0 ? src.length : e + 2; continue; }
    if (c === "'") { i = skipQuoted(src, i); continue; }
    if (c === '"') {
      const end = skipQuoted(src, i), raw = src.slice(i, end);
      let value = raw.slice(1, -1);
      try { value = JSON.parse(raw); } catch (e) { /* رشتهٔ غیر JSON؛ متن خام */ }
      out.push({ q: '"', value, start: i, end });
      i = end; continue;
    }
    if (c === "`") { const end = skipTemplate(src, i); out.push({ q: "`", value: src.slice(i + 1, end - 1), start: i, end }); i = end; continue; }
    i++;
  }
  return out;
}

// آرایهٔ literal که با «[» در idx شروع می‌شود ← مقدار (JSON‌گونه) یا null
function parseArrayAt(src, idx) {
  let depth = 0, i = idx, inStr = false;
  for (; i < src.length; i++) {
    const c = src[i];
    if (inStr) { if (c === "\\") i++; else if (c === '"') inStr = false; continue; }
    if (c === '"') { inStr = true; continue; }
    if (c === "[") depth++;
    if (c === "]") { depth--; if (depth === 0) break; }
  }
  if (depth !== 0) return null;
  try { return JSON.parse(src.slice(idx, i + 1).replace(/,\s*\]/g, "]")); } catch (e) { return null; }
}

// برای قالب‌های حلقه‌ای: نزدیک‌ترین «for (const [a, b] of X)» پیش از literal
function loopRowsBefore(src, pos) {
  const re = /for\s*\(\s*const\s*\[([^\]]+)\]\s*of\s*/g;
  let m, last = null;
  while ((m = re.exec(src)) && m.index < pos) last = m;
  if (!last) return null;
  const names = last[1].split(",").map((x) => x.trim());
  let k = last.index + last[0].length, rows = null;
  if (src[k] === "[") rows = parseArrayAt(src, k);
  else {
    const id = /^(\w+)/.exec(src.slice(k));
    if (id) { const d = new RegExp("const\\s+" + id[1] + "\\s*=\\s*\\[").exec(src.slice(0, k)); if (d) rows = parseArrayAt(src, d.index + d[0].length - 1); }
  }
  return rows && Array.isArray(rows) && rows.every((r) => Array.isArray(r) && r.every((x) => typeof x === "string")) ? { names, rows } : null;
}

const DDL_LIKE = /^\s*(ALTER\s+TABLE|CREATE\s+(UNIQUE\s+)?INDEX|CREATE\s+TABLE|DROP\s+(TABLE|INDEX))\b/i;

// خروجی: { ddl: [Table…]، statements: [{src, text}]  (به ترتیب منبع، غیر از آرایهٔ DDL)، desync }
function extractJsDdl(srcText, file, ctx, opts = {}) {
  const strings = scanJsStrings(srcText);
  const ddlStart = opts.ddlArray ? srcText.indexOf("const DDL = [") : -1;
  let ddlEnd = -1;
  if (ddlStart >= 0) { const arrIdx = srcText.indexOf("[", ddlStart); let depth = 0; for (let i = arrIdx; i < srcText.length; i++) { const c = srcText[i]; if (c === "`") { i = skipTemplate(srcText, i) - 1; continue; } if (c === "[") depth++; if (c === "]") { depth--; if (depth === 0) { ddlEnd = i; break; } } } }
  const out = { ddl: [], statements: [], runtime: [], desync: false };
  let createLiterals = 0;
  for (const s of strings) {
    const src = { file, line: lineOf(srcText, s.start) };
    const inDdl = ddlStart >= 0 && s.start > ddlStart && s.start < ddlEnd;
    if (!DDL_LIKE.test(s.value)) continue;
    const body = blankSqlComments(s.value);
    if (inDdl) {
      const t = parseCreateTable(body.trim(), src, ctx);
      if (t) { out.ddl.push(t); createLiterals++; } else ctx.unsup(src, "DDL_ENTRY", body);
      continue;
    }
    if (/^\s*CREATE\s+TABLE\b/i.test(body)) {
      const t = parseCreateTable(body.trim(), src, ctx);
      if (t) out.runtime.push(t); else ctx.unsup(src, "CREATE_TABLE", body);
      continue;
    }
    if (/\?\?/.test(body)) { ctx.unsup(src, "PARAM_DDL", body); continue; }
    if (s.q === "`" && /\$\{/.test(body)) {
      const lp = loopRowsBefore(srcText, s.start);
      const vars = [...body.matchAll(/\$\{(\w+)\}/g)].map((x) => x[1]);
      if (!lp || vars.some((v) => !lp.names.includes(v)) || /\$\{(?!\w+\})/.test(body)) { ctx.unsup(src, "DYNAMIC_DDL", body); continue; }
      for (const row of lp.rows) {
        let text = body;
        lp.names.forEach((n, ix) => { text = text.split("${" + n + "}").join(row[ix]); });
        out.statements.push({ src, text: text.trim(), row });
      }
      continue;
    }
    out.statements.push({ src, text: body.trim() });
  }
  if (opts.ddlArray) {
    const plain = (srcText.slice(ddlStart, ddlEnd).match(/CREATE TABLE IF NOT EXISTS/g) || []).length;
    if (plain !== createLiterals) { out.desync = true; ctx.unsup({ file, line: 1 }, "SCAN_DESYNC", `DDL literals ${createLiterals} != ${plain}`); }
  }
  return out;
}

// ------------------------------------------------------------------ وصله‌ها (سازگاری نصب‌های قدیمی)
// op: addColumn | modifyColumn | addIndex | addPk | dropPk | addFk | dropFk
function statementsToPatches(statements, ctx, origin) {
  const patches = [];
  for (const st of statements) {
    if (/^CREATE\s+(UNIQUE\s+)?INDEX\b/i.test(st.text)) {
      const ci = parseCreateIndex(st.text);
      if (ci) patches.push({ op: "addIndex", table: ci.table, name: ci.name, kind: ci.kind, cols: ci.cols, src: st.src, origin });
      else ctx.unsup(st.src, "STATEMENT", st.text);
    } else if (/^ALTER\s+TABLE\b/i.test(st.text)) {
      const alt = parseAlter(st.text, st.src, ctx);
      if (alt) for (const s of alt.specs) patches.push({ ...s, table: alt.table, src: st.src, origin });
    } else ctx.unsup(st.src, "STATEMENT", st.text);
  }
  return patches;
}

// Migration خودکار .js: فقط h.addColumn / h.addIndex با آرگومان literal؛ همهٔ چیزهای دیگر «پشتیبانی‌نشده» گزارش می‌شود
function parseAutoMigration(name, text, ctx) {
  const src0 = { file: "migrations/" + name, line: 1 };
  const patches = [];
  const body = text.replace(/\/\/[^\n]*/g, (c) => " ".repeat(c.length));
  const calls = [...body.matchAll(/\b(?:h|helpers)\.(\w+)\s*\(/g)];
  let ok = 0;
  for (const c of calls) {
    const src = { file: src0.file, line: lineOf(text, c.index) };
    if (["hasTable", "hasColumn", "hasIndex"].includes(c[1])) { ok++; continue; }   // فقط‌خواندنی
    if (c[1] === "addColumn") {
      const m = /^\s*"(\w+)"\s*,\s*"(\w+)"\s*,\s*"([^"]*)"\s*\)/.exec(body.slice(c.index + c[0].length));
      if (!m) { ctx.unsup(src, "MIGRATION_ARGS", "addColumn با آرگومان غیر literal"); continue; }
      const def = parseColumnDef(m[3]);
      for (const u of def.unsupported) ctx.unsup(src, "COLUMN_TOKEN", `${m[1]}.${m[2]}: ${u}`);
      patches.push({ op: "addColumn", table: m[1], name: m[2], def, src, origin: name }); ok++;
    } else if (c[1] === "addIndex") {
      const m = /^\s*"(\w+)"\s*,\s*"(\w+)"\s*,\s*\[([^\]]*)\]\s*\)/.exec(body.slice(c.index + c[0].length));
      if (!m || !/^\s*("[\w]+"\s*(,\s*"[\w]+"\s*)*)$/.test(m[3])) { ctx.unsup(src, "MIGRATION_ARGS", "addIndex با آرگومان غیر literal"); continue; }
      patches.push({ op: "addIndex", table: m[1], name: m[2], kind: "INDEX", cols: m[3].split(",").map((x) => x.trim().replace(/"/g, "")), src, origin: name }); ok++;
    } else ctx.unsup(src, "MIGRATION_HELPER", `h.${c[1]}`);
  }
  for (const m of body.matchAll(/\b(?:conn|connection)\.query\s*\(/g)) ctx.unsup({ file: src0.file, line: lineOf(text, m.index) }, "MIGRATION_RAW_SQL", "conn.query مستقیم");
  if (!/\bup\b/.test(body)) ctx.unsup(src0, "MIGRATION_SHAPE", "تابع up پیدا نشد");
  return patches;
}

// ------------------------------------------------------------------ مقایسه
const cloneTable = (t) => ({ ...t, columns: new Map(t.columns), indexes: new Map(t.indexes), fks: new Map(t.fks), checks: new Map(t.checks) });

// وصله روی مدل «جدول‌ساختهٔ ensureTables» (ساخته‌شده با DDL) با معنای مشروط: ADD اگر نبود؛ اگر بود بی‌اثر
function applyPatchLenient(tbl, p, ctx) {
  if (p.op === "addColumn") { if (!tbl.columns.has(p.name)) setColumn(tbl, p.name, p.def, p.src); }
  else if (p.op === "modifyColumn") { if (tbl.columns.has(p.name)) setColumn(tbl, p.name, p.def, p.src); }
  else if (p.op === "addIndex") {
    const cur = tbl.indexes.get(p.name);
    if (!cur) tbl.indexes.set(p.name, { name: p.name, kind: p.kind, cols: p.cols, src: p.src });
    else if (idxSig(cur) !== idxSig(p)) ctx.find("INDEX_NAME_COLLISION", p.src, tbl.name, p.name,
      `ایندکس ${p.name} با ستون‌های ${idxSig(p)} ساخته نمی‌شود چون ایندکسی با همین نام و ستون‌های ${idxSig(cur)} از قبل هست (${where(cur.src)}); بررسی «هست/نیست» فقط با نام انجام می‌شود`);
  } else if (p.op === "addPk") { if (!tbl.pk) { tbl.pk = p.cols; tbl.pkSrc = p.src; } }
  else if (p.op === "addFk") { if (!tbl.fks.has(p.name)) tbl.fks.set(p.name, { ...p.fk, name: p.name, src: p.src }); }
}

function defDiffOnlyDefault(a, b) { return a.type === b.type && a.nullable === b.nullable && a.ai === b.ai && a.onUpdate === b.onUpdate; }

// مقایسهٔ دو جدول مؤثر. S = نصب تازه، E = ساخت‌وسازگاری هنگام راه‌اندازی
function compareTables(S, E, ctx, ex, used) {
  const t = S.name;
  for (const [n, c] of E.columns) {
    const s = S.columns.get(n);
    if (!s) { ctx.find("COLUMN_ONLY_IN_STARTUP", c.src, t, n, `ستون ${n} (${c.sig}) هنگام راه‌اندازی ساخته می‌شود ولی در schema.sql نیست`); continue; }
    if (s.sig !== c.sig) {
      const hit = defDiffOnlyDefault(s.def, c.def) && ex.persianDefaults.find((x) => x.table === t && x.column === n && x.startup === c.def.def && x.schema === s.def.def);
      if (hit) { used.add("persianDefault:" + t + "." + n); continue; }
      ctx.find("COLUMN_DEF_MISMATCH", c.src, t, n, `تعریف ستون ناهماهنگ است: ensureTables/سازگاری «${c.sig}» (${where(c.src)}) ≠ schema.sql «${s.sig}» (${where(s.src)})`);
    }
  }
  for (const [n, s] of S.columns) if (!E.columns.has(n)) ctx.find("COLUMN_ONLY_IN_SCHEMA", s.src, t, n, `ستون ${n} (${s.sig}) در schema.sql هست ولی هیچ‌یک از ساخت/سازگاری‌های راه‌اندازی آن را نمی‌سازد`);
  compareIndexes(S, E, ctx);
  compareRest(S, E, ctx);
}

function compareIndexes(S, E, ctx) {
  const t = S.name;
  for (const [n, i] of E.indexes) {
    const s = S.indexes.get(n);
    if (!s) ctx.find("INDEX_ONLY_IN_STARTUP", i.src, t, n, `ایندکس ${n} ${idxSig(i)} هنگام راه‌اندازی ساخته می‌شود ولی در schema.sql نیست (نصب تازه فقط با schema.sql آن را ندارد تا اولین اجرای سرور)`);
    else if (idxSig(s) !== idxSig(i)) ctx.find("INDEX_DEF_MISMATCH", i.src, t, n, `ایندکس ${n} ناهماهنگ است: ${idxSig(i)} (${where(i.src)}) ≠ schema.sql ${idxSig(s)} (${where(s.src)})`);
  }
  for (const [n, s] of S.indexes) if (!E.indexes.has(n)) ctx.find("INDEX_ONLY_IN_SCHEMA", s.src, t, n, `ایندکس ${n} ${idxSig(s)} در schema.sql هست ولی هنگام راه‌اندازی ساخته نمی‌شود`);
}

function compareRest(S, E, ctx) {
  const t = S.name;
  if ((S.pk || []).join(",") !== (E.pk || []).join(",")) ctx.find("PK_MISMATCH", E.pkSrc || E.src, t, "PRIMARY", `کلید اصلی ناهماهنگ: راه‌اندازی (${(E.pk || []).join(",") || "ندارد"}) ≠ schema.sql (${(S.pk || []).join(",") || "ندارد"})`);
  if (E.engine && S.engine !== E.engine) ctx.find("ENGINE_MISMATCH", E.src, t, "ENGINE", `موتور ذخیره‌سازی: ${E.engine} ≠ ${S.engine}`);
  for (const [n, f] of E.fks) {
    const s = S.fks.get(n);
    if (!s) ctx.find("FK_ONLY_IN_STARTUP", f.src, t, n, `کلید خارجی ${n} فقط هنگام راه‌اندازی ساخته می‌شود`);
    else if (fkSig(s) !== fkSig(f)) ctx.find("FK_DEF_MISMATCH", f.src, t, n, `کلید خارجی ${n}: ${fkSig(f)} (${where(f.src)}) ≠ schema.sql ${fkSig(s)} (${where(s.src)})`);
  }
  for (const [n, s] of S.fks) if (!E.fks.has(n)) ctx.find("FK_ONLY_IN_SCHEMA", s.src, t, n, `کلید خارجی ${n} فقط در schema.sql است`);
  for (const [k, c] of E.checks) { const s = S.checks.get(k); if (!s || s.expr !== c.expr) ctx.find("CHECK_MISMATCH", c.src, t, c.name || k, "قید CHECK ناهماهنگ"); }
  for (const [k, c] of S.checks) if (!E.checks.has(k)) ctx.find("CHECK_MISMATCH", c.src, t, c.name || k, "قید CHECK فقط در schema.sql است");
}

// وصله‌ای که جدولش در DDL ensureTables نیست ← مستقیم با effS
function comparePatchToSchema(p, db, ctx) {
  const S = db.get(p.table);
  if (!S) { ctx.find("TABLE_MISSING_IN_SCHEMA", p.src, p.table, "", `${p.origin}: جدول ${p.table} در schema.sql نیست`); return; }
  const obj = p.name || "";
  if (p.op === "addColumn" || p.op === "modifyColumn") {
    const s = S.columns.get(p.name);
    if (!s) ctx.find("COLUMN_ONLY_IN_STARTUP", p.src, p.table, p.name, `${p.origin}: ستون ${p.name} (${p.def.sig}) افزوده می‌شود ولی در schema.sql نیست`);
    else if (s.sig !== p.def.sig) ctx.find("COLUMN_DEF_MISMATCH", p.src, p.table, p.name, `${p.origin}: «${p.def.sig}» (${where(p.src)}) ≠ schema.sql «${s.sig}» (${where(s.src)})`);
  } else if (p.op === "addIndex") {
    const s = S.indexes.get(p.name);
    if (!s) ctx.find("INDEX_ONLY_IN_STARTUP", p.src, p.table, p.name, `${p.origin}: ایندکس ${p.name} ${idxSig(p)} ساخته می‌شود ولی در schema.sql نیست (نصب تازه فقط با schema.sql آن را ندارد تا اولین اجرای سرور)`);
    else if (idxSig(s) !== idxSig(p)) ctx.find("INDEX_NAME_COLLISION", p.src, p.table, p.name, `${p.origin}: ایندکس ${p.name} ${idxSig(p)} ≠ ایندکسِ هم‌نام در schema.sql ${idxSig(s)} (${where(s.src)})`);
  } else if (p.op === "addPk") {
    if ((S.pk || []).join(",") !== p.cols.join(",")) ctx.find("PK_MISMATCH", p.src, p.table, "PRIMARY", `${p.origin}: کلید اصلی ${p.cols} ≠ schema.sql ${(S.pk || []).join(",")}`);
  } else if (p.op === "addFk") {
    const s = S.fks.get(p.name);
    if (!s) ctx.find("FK_ONLY_IN_STARTUP", p.src, p.table, p.name, `${p.origin}: کلید خارجی ${p.name} در schema.sql نیست`);
    else if (fkSig(s) !== fkSig(p.fk)) ctx.find("FK_DEF_MISMATCH", p.src, p.table, p.name, `${p.origin}: ${fkSig(p.fk)} ≠ schema.sql ${fkSig(s)}`);
  }
  return obj;
}

// اعتبار درونی یک مدل: ستون‌های ایندکس/کلید موجودند؛ کلید خارجی به ستونی هم‌نوع اشاره می‌کند
function validateModel(db, lookup, ctx, label) {
  for (const t of db.values()) {
    const needCol = (cols, what, src, obj) => { for (const c of cols) if (!t.columns.has(c)) ctx.find("REF_COLUMN_MISSING", src, t.name, obj, `${label}: ${what} به ستون ناموجود «${c}» اشاره می‌کند`); };
    if (t.pk) needCol(t.pk, "PRIMARY KEY", t.pkSrc || t.src, "PRIMARY");
    for (const i of t.indexes.values()) needCol(i.cols.map((c) => c.replace(/\(.*\)$/, "")), `ایندکس ${i.name}`, i.src, i.name);
    for (const f of t.fks.values()) {
      needCol(f.cols, `کلید خارجی ${f.name}`, f.src, f.name);
      const r = lookup(f.refTable);
      if (!r) { ctx.find("REF_TABLE_MISSING", f.src, t.name, f.name, `${label}: کلید خارجی ${f.name} به جدول ناموجود «${f.refTable}» اشاره می‌کند`); continue; }
      f.refCols.forEach((rc, k) => {
        const a = r.columns.get(rc), b = t.columns.get(f.cols[k]);
        if (!a) ctx.find("REF_COLUMN_MISSING", f.src, t.name, f.name, `${label}: ستون «${f.refTable}.${rc}» وجود ندارد`);
        else if (b && a.def.type !== b.def.type) ctx.find("FK_TYPE_MISMATCH", f.src, t.name, f.name, `${label}: نوع ${t.name}.${f.cols[k]} (${b.def.type}) با ${f.refTable}.${rc} (${a.def.type}) یکی نیست`);
      });
    }
  }
}

// ------------------------------------------------------------------ SQLهای تاریخی (۰۰۲–۰۰۵) — فقط متن
function analyzeHistorical(files, S, ctx, rerunKeys) {
  const scratch = new Map();
  const touched = [];   // اشیایی که این فایل‌ها ساخته/اضافه کرده‌اند و باید در effS هنوز باشند
  const destructive = [];
  for (const f of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    const text = f.text, blank = blankSqlComments(text), file = "migrations/" + f.name;
    for (const st of splitStatements(blank)) {
      const src = { file, line: lineOf(text, st.start) };
      if (/^USE\b/i.test(st.text)) continue;
      let m;
      if ((m = /^DROP\s+TABLE\s+IF\s+EXISTS\s+`?(\w+)`?$/i.exec(st.text))) { scratch.delete(m[1]); destructive.push({ file, table: m[1], line: src.line }); continue; }
      if (/^CREATE\s+TABLE\b/i.test(st.text)) {
        const t = parseCreateTable(st.text, src, ctx);
        if (!t) continue;
        scratch.set(t.name, t);
        touched.push({ kind: "table", table: t.name });
      } else if (/^ALTER\s+TABLE\b/i.test(st.text)) {
        const alt = parseAlter(st.text, src, ctx);
        if (!alt) continue;
        if (scratch.has(alt.table)) applyAlterStrict(scratch, alt, src, ctx, "HISTORICAL_SEQUENCE");
        for (const s of alt.specs) if (!scratch.has(alt.table) || true) touched.push({ kind: s.op, table: alt.table, name: s.name, spec: s, src });
      } else ctx.unsup(src, "STATEMENT", st.text);
    }
  }
  // زیرمجموعه: اثر تجمعی جدول‌های ساخته‌شده در همین فایل‌ها
  for (const T of scratch.values()) {
    const cur = S.get(T.name);
    if (!cur) { ctx.find("HISTORICAL_DRIFT", T.src, T.name, "", `جدول ${T.name} در SQL تاریخی ساخته می‌شود ولی در schema.sql نیست`); continue; }
    for (const [n, c] of T.columns) {
      const s = cur.columns.get(n);
      if (!s) ctx.find("HISTORICAL_DRIFT", c.src, T.name, n, `ستون ${n} در SQL تاریخی هست ولی در schema.sql نیست`);
      else if (s.sig !== c.sig) ctx.find("HISTORICAL_DRIFT", c.src, T.name, n, `ستون ${n}: SQL تاریخی «${c.sig}» ≠ schema.sql «${s.sig}»`);
    }
    for (const [n, i] of T.indexes) { const s = cur.indexes.get(n); if (!s || idxSig(s) !== idxSig(i)) ctx.find("HISTORICAL_DRIFT", i.src, T.name, n, `ایندکس ${n}: SQL تاریخی ${idxSig(i)} در schema.sql ${s ? idxSig(s) : "نیست"}`); }
    for (const [n, f] of T.fks) { const s = cur.fks.get(n); if (!s || fkSig(s) !== fkSig(f)) ctx.find("HISTORICAL_DRIFT", f.src, T.name, n, `کلید خارجی ${n}: SQL تاریخی ${fkSig(f)} در schema.sql ${s ? fkSig(s) : "نیست"}`); }
  }
  // ALTERهای تاریخی روی جدول‌هایی که در همین فایل‌ها ساخته نشده‌اند (مثل personnel.notes)
  for (const x of touched) {
    if (x.kind !== "addColumn" || scratch.has(x.table)) continue;
    const cur = S.get(x.table), s = cur && cur.columns.get(x.name);
    if (!s) ctx.find("HISTORICAL_DRIFT", x.src, x.table, x.name, `ستونِ افزوده‌شده در SQL تاریخی در schema.sql نیست`);
    else if (s.sig !== x.spec.def.sig) ctx.find("HISTORICAL_DRIFT", x.src, x.table, x.name, `SQL تاریخی «${x.spec.def.sig}» ≠ schema.sql «${s.sig}»`);
  }
  return { destructive, scratchTables: [...scratch.keys()] };
}

// ------------------------------------------------------------------ تحلیل اصلی
// sources: { schemaSql, ensureJs, appJs, dedSummaryJs, migrateJs, migrationFiles: [{name, text}] }
function analyze(sources, exceptions) {
  const ex = exceptions;
  const ctx = new Ctx(), used = new Set();
  const FILES = { schema: "schema.sql", ensure: "server/ensureTables.js", app: "server/app.js", ded: "server/deductionSummary.js", migrate: "server/migrate.js" };

  // ۱) schema.sql
  const S = loadSchemaSql(sources.schemaSql, FILES.schema, ctx);
  validateModel(S.db, (n) => S.db.get(n), ctx, "schema.sql");
  // اجرای دوباره
  if (S.rerunUnsafe.length) {
    const first = S.rerunUnsafe[0];
    ctx.find("SCHEMA_NOT_RERUNNABLE", first.src, first.table, "ALTER", `schema.sql ${S.rerunUnsafe.length} دستور ALTER ... ADD بدون محافظ «ستون موجود نیست» دارد (مثلاً ${where(first.src)}) که در اجرای دوم یا روی ستونِ از-قبل-موجود خطا می‌دهند؛ سرِ فایل و setup-db.js آن را «امن برای اجرای مجدد» معرفی می‌کنند`);
  }

  // ۲) ensureTables.js
  const E = extractJsDdl(sources.ensureJs, FILES.ensure, ctx, { ddlArray: true });
  const ddlModel = new Map();
  for (const t of E.ddl) {
    if (ddlModel.has(t.name)) { ctx.find("DUPLICATE_DEFINITION", t.src, t.name, "", "جدول دوبار در آرایهٔ DDL آمده است"); continue; }
    ddlModel.set(t.name, t);
  }
  const compat = statementsToPatches(E.statements, ctx, "ensureTables.js");

  // جدول‌های زمان اجرا (مثل app_flags): همهٔ تعریف‌ها باید یکسان و در schema.sql نباشند
  const runtimeDefs = [...E.runtime];
  const A = extractJsDdl(sources.appJs, FILES.app, ctx);
  const appPatches = statementsToPatches(A.statements, ctx, "app.js");
  runtimeDefs.push(...A.runtime);
  const D = extractJsDdl(sources.dedSummaryJs, FILES.ded, ctx);
  runtimeDefs.push(...D.runtime);
  // migrate.js فقط توابع کمکیِ عمومی (addColumn/addIndex با نام پویا) دارد؛ تنها DDL ثابتش TABLE_SQL است
  // schema_migrations از TABLE_SQL (قالب) در migrate.js
  const tsql = /const TABLE_SQL = `([\s\S]*?)`;/.exec(sources.migrateJs);
  if (tsql) { const t = parseCreateTable(blankSqlComments(tsql[1]).trim(), { file: FILES.migrate, line: lineOf(sources.migrateJs, tsql.index) }, ctx); if (t) runtimeDefs.push(t); }
  else ctx.unsup({ file: FILES.migrate, line: 1 }, "TABLE_SQL", "TABLE_SQL پیدا نشد");

  // ۳) Migrationهای خودکار و تاریخی
  const autoFiles = sources.migrationFiles.filter((f) => AUTO_MIGRATION_RE.test(f.name)).sort((a, b) => a.name.localeCompare(b.name));
  const sqlFiles = sources.migrationFiles.filter((f) => /\.sql$/i.test(f.name));
  const migPatches = [];
  for (const f of autoFiles) migPatches.push(...parseAutoMigration(f.name, f.text, ctx));
  for (const f of sources.migrationFiles) {
    if (AUTO_MIGRATION_RE.test(f.name) || /\.sql$/i.test(f.name) || /^README\.md$/i.test(f.name)) continue;
    ctx.find("MIGRATION_FILE_UNKNOWN", { file: "migrations/" + f.name, line: 1 }, "", f.name, "فایل ناشناخته در migrations/ (نه Migration خودکار .js، نه SQL تاریخی)");
  }
  for (const f of sqlFiles) {
    if (!ex.historicalSql.includes(f.name)) ctx.find("MIGRATION_SQL_NOT_HISTORICAL", { file: "migrations/" + f.name, line: 1 }, "", f.name,
      "فایل .sql تازه در migrations/ هرگز خودکار اجرا نمی‌شود (migrate.js فقط .js می‌خواند)؛ Migration تازه را به‌صورت NNN_name.js بنویسید");
    if (!HISTORICAL_SQL_RE.test(f.name)) ctx.find("MIGRATION_FILE_UNKNOWN", { file: "migrations/" + f.name, line: 1 }, "", f.name, "نام فایل SQL با الگوی NNN_name.sql نمی‌خواند");
  }
  for (const n of ex.historicalSql) if (!sqlFiles.some((f) => f.name === n)) ctx.find("MIGRATION_SQL_NOT_HISTORICAL", { file: "migrations/" + n, line: 1 }, "", n, "فایل SQL تاریخی فهرست‌شده پیدا نشد");
  const hist = analyzeHistorical(sqlFiles.filter((f) => ex.historicalSql.includes(f.name)), S.db, ctx);

  // ۴) جدول‌های مشترک و فقط‌-schema
  const schemaOnly = [...S.db.keys()].filter((n) => !ddlModel.has(n)).sort();
  const startupOnly = [...ddlModel.keys()].filter((n) => !S.db.has(n)).sort();
  for (const n of startupOnly) ctx.find("TABLE_ONLY_IN_STARTUP", ddlModel.get(n).src, n, "", `جدول ${n} را ensureTables می‌سازد ولی در schema.sql نیست`);
  for (const n of schemaOnly) {
    if (ex.schemaOnlyTables.some((x) => x.name === n)) { used.add("schemaOnly:" + n); continue; }
    ctx.find("TABLE_ONLY_IN_SCHEMA", S.db.get(n).src, n, "", `جدول ${n} فقط در schema.sql هست و ensureTables آن را نمی‌سازد (در فهرست مستند جدول‌های هسته نیست)`);
  }

  // وصله‌ها به ترتیب اجرای سرور: app.js ← ensureTables (ALTERها ← ensureIndexes) ← Migrationها
  const patches = [...appPatches, ...compat, ...migPatches];
  const effE = new Map([...ddlModel].map(([k, v]) => [k, cloneTable(v)]));
  const seenPatchObjs = new Set();
  for (const p of patches) {
    if (effE.has(p.table)) applyPatchLenient(effE.get(p.table), p, ctx);
    else {
      const key = `${p.op}|${p.table}|${p.name || ""}`;
      if (!seenPatchObjs.has(key)) { seenPatchObjs.add(key); comparePatchToSchema(p, S.db, ctx); }
    }
  }
  for (const [n, E1] of effE) { const S1 = S.db.get(n); if (S1) compareTables(S1, E1, ctx, ex, used); }
  const lookup = (n) => effE.get(n) || S.db.get(n);
  validateModel(effE, lookup, ctx, "ensureTables.js");

  // ۵) پوشش: هر ستونی که schema.sql با ALTER اضافه می‌کند (یعنی نصب‌های قدیمی‌تر ندارند) باید گام سازگاری داشته باشد
  for (const [table, cols] of S.altered) for (const c of cols) {
    if (!patches.some((p) => p.op === "addColumn" && p.table === table && p.name === c)) {
      const s = S.db.get(table) && S.db.get(table).columns.get(c);
      ctx.find("COVERAGE_MISSING", s ? s.src : { file: FILES.schema, line: 1 }, table, c, `schema.sql ستون ${c} را با ALTER اضافه می‌کند ولی هیچ گام سازگاری (ensureTables.js / app.js / Migration خودکار) آن را برای نصب‌های قدیمی نمی‌افزاید`);
    }
  }

  // ۶) جدول‌های زمان اجرا (فقط تعریف داخلی؛ عمداً در schema.sql نیستند)
  const byName = new Map();
  for (const t of runtimeDefs) { if (!byName.has(t.name)) byName.set(t.name, []); byName.get(t.name).push(t); }
  for (const [name, defs] of byName) {
    const sigs = new Set(defs.map((d) => tableSigText(d)));
    if (sigs.size > 1) ctx.find("RUNTIME_TABLE_MISMATCH", defs[1].src, name, "", `تعریف‌های زمان اجرای ${name} یکسان نیستند: ${defs.map((d) => where(d.src)).join("، ")}`);
    if (S.db.has(name)) {
      if (name === "schema_migrations") {   // هم در schema.sql هست هم در migrate.js: باید یکی باشند
        const a = S.db.get(name), b = defs[0]; const cmp = new Ctx();
        compareTables(a, b, cmp, ex, used);
        for (const f of cmp.findings) ctx.findings.push({ ...f, code: "RUNTIME_TABLE_MISMATCH", key: `RUNTIME_TABLE_MISMATCH|${name}|${f.object}` });
      }
      continue;
    }
    if (ex.runtimeTables.some((x) => x.name === name)) used.add("runtimeTable:" + name);
    else ctx.find("RUNTIME_TABLE_UNDOCUMENTED", defs[0].src, name, "", `جدول ${name} فقط هنگام اجرا ساخته می‌شود و در schema.sql نیست، ولی در فهرست اختلاف‌های عمدی نیامده`);
  }

  // ۷) گام‌های فقط‌-قدیمی که ensureTables می‌شناسد ولی مقایسه‌شان معنایی ندارد (برای گزارش)
  const legacyOnly = compat.filter((p) => p.op === "dropPk" || p.op === "dropFk").map((p) => `${p.table}:${p.op}${p.name ? " " + p.name : ""} (${where(p.src)})`);

  ctx.findings.sort((a, b) => (a.file + a.line + a.key).localeCompare(b.file + b.line + b.key));
  const seen = new Set();
  const findings = ctx.findings.filter((f) => (seen.has(f.key) ? false : (seen.add(f.key), true)));
  return {
    findings, unsupported: dedupe(ctx.unsupported), usedExceptions: used, legacyOnly,
    stats: { schemaTables: S.db.size, startupTables: ddlModel.size, schemaOnly, startupOnly, guarded: S.stats, patches: patches.length, autoMigrations: autoFiles.map((f) => f.name), historical: sqlFiles.map((f) => f.name), runtimeTables: [...byName.keys()], destructive: hist.destructive },
    nonAscii: S.nonAscii, models: { schema: S.db, startup: effE, ddl: ddlModel },
  };
}
function tableSigText(t) {
  return [...t.columns.values()].map((c) => `${c.name}:${c.sig}`).sort().join(";") + "|" + [...t.indexes.values()].map((i) => i.name + idxSig(i)).sort().join(";") + "|" + (t.pk || []).join(",");
}
function dedupe(list) { const seen = new Set(); return list.filter((u) => (seen.has(u.key) ? false : (seen.add(u.key), true))); }

// ------------------------------------------------------------------ بارگذاری از دیسک و گزارش
function loadSources(root = ROOT) {
  const rd = (p) => fs.readFileSync(path.join(root, p), "utf8");
  const mdir = path.join(root, "migrations");
  return {
    schemaSql: rd("schema.sql"), ensureJs: rd("server/ensureTables.js"), appJs: rd("server/app.js"),
    dedSummaryJs: rd("server/deductionSummary.js"), migrateJs: rd("server/migrate.js"),
    migrationFiles: fs.readdirSync(mdir).sort().map((name) => ({ name, text: fs.readFileSync(path.join(mdir, name), "utf8") })),
  };
}

// مقایسهٔ نتیجه با فهرست‌های مستند: unexpected = اختلاف جدید، stale = ورودی فهرستی که دیگر لازم نیست
function evaluate(result, exceptions) {
  const knownKeys = new Map(exceptions.knownDrift.map((k) => [k.key, k]));
  const unexpected = result.findings.filter((f) => !knownKeys.has(f.key));
  const found = new Set(result.findings.map((f) => f.key));
  const staleDrift = exceptions.knownDrift.filter((k) => !found.has(k.key));
  const knownUns = new Map(exceptions.knownUnsupported.map((k) => [k.key, k]));
  const unexpectedUnsupported = result.unsupported.filter((u) => !knownUns.has(u.key));
  const foundU = new Set(result.unsupported.map((u) => u.key));
  const staleUnsupported = exceptions.knownUnsupported.filter((k) => !foundU.has(k.key));
  const intentionalKeys = [
    ...exceptions.runtimeTables.map((x) => "runtimeTable:" + x.name),
    ...exceptions.schemaOnlyTables.map((x) => "schemaOnly:" + x.name),
    ...exceptions.persianDefaults.map((x) => `persianDefault:${x.table}.${x.column}`),
  ];
  const staleIntentional = intentionalKeys.filter((k) => !result.usedExceptions.has(k));
  return { unexpected, staleDrift, unexpectedUnsupported, staleUnsupported, staleIntentional, known: result.findings.filter((f) => knownKeys.has(f.key)) };
}

const fmt = (f) => `[${f.code}] ${f.file}:${f.line}  ${f.table}${f.object ? "." + f.object : ""} — ${f.message}`;
const fmtU = (u) => `[UNSUPPORTED:${u.id}] ${u.file}:${u.line}  ${u.detail}`;

module.exports = { Ctx, analyze, evaluate, loadSources, fmt, fmtU, blankSqlComments, splitStatements, splitTop, parseColumnDef, parseCreateTable, parseAlter, scanJsStrings, ROOT, AUTO_MIGRATION_RE };

// ------------------------------------------------------------------ خط فرمان: گزارش خواندنی (هیچ تغییری نمی‌دهد)
if (require.main === module) {
  const ex = require("./schemaExceptions");
  const res = analyze(loadSources(), ex), ev = evaluate(res, ex);
  const out = [];
  out.push(`schema.sql: ${res.stats.schemaTables} جدول | ensureTables DDL: ${res.stats.startupTables} جدول | وصله‌های سازگاری: ${res.stats.patches} | Migration خودکار: ${res.stats.autoMigrations.join(", ")} | SQL تاریخی: ${res.stats.historical.join(", ")}`);
  out.push(`\n== اختلاف‌های عمدی و مستند ==`);
  for (const x of ex.runtimeTables) out.push(`  جدول زمان‌اجرا ${x.name}: ${x.reason}`);
  for (const x of ex.persianDefaults) out.push(`  پیش‌فرض ${x.table}.${x.column}: ensureTables ${x.startup} ≠ schema.sql ${x.schema} — ${x.reason}`);
  for (const x of ex.schemaOnlyTables) out.push(`  فقط-schema.sql ${x.name}: ${x.reason}`);
  out.push(`\n== اختلاف‌های واقعی شناخته‌شده (گزارش برای تأیید؛ اصلاح نشده‌اند) ==`);
  for (const f of ev.known) out.push("  " + fmt(f));
  if (!ev.known.length) out.push("  (ندارد)");
  if (ev.staleDrift.length) { out.push(`\n== ورودی کهنهٔ knownDrift (اصلاح شده؛ از schemaExceptions.js حذف شود) ==`); for (const k of ev.staleDrift) out.push("  " + k.key); }
  out.push(`\n== اختلاف جدید/ناشناخته ==`);
  for (const f of ev.unexpected) out.push("  " + fmt(f));
  if (!ev.unexpected.length) out.push("  (ندارد)");
  out.push(`\n== ساختارهای پشتیبانی‌نشده (نه هم‌ارز فرض می‌شوند، نه خطا) ==`);
  for (const u of res.unsupported) out.push("  " + fmtU(u));
  out.push(`\n== مقایسه نمی‌شود ==`);
  for (const n of ex.notCompared) out.push("  " + n);
  console.log(out.join("\n"));
  process.exitCode = ev.unexpected.length || ev.staleDrift.length || ev.unexpectedUnsupported.length ? 1 : 0;
}
