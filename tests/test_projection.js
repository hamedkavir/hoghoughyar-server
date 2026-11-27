// بند ۴۴ (v121): ستون‌های صریح به‌جای SELECT * در دوره‌ها و درگذشتگان (بدون تغییر قرارداد پاسخ)
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const H = require("./helpers");
const { run } = H;

const ROOT = path.join(__dirname, "..");
const norm = (sql) => sql.replace(/\s+/g, " ").trim();
// ستون‌های یک CREATE TABLE (از schema.sql یا ensureTables.js)
function tableCols(file, table) {
  const s = fs.readFileSync(path.join(ROOT, file), "utf8");
  const m = s.match(new RegExp("CREATE TABLE IF NOT EXISTS `?" + table + "`? \\(([\\s\\S]*?)\\)\\s*ENGINE"));
  assert.ok(m, `جدول ${table} در ${file} پیدا نشد`);
  const body = m[1].split("\n").map((l) => l.replace(/--.*$/, "")).join("\n");   // توضیحات SQL حذف می‌شوند
  return new Set(body.split(/,\s*(?![^()]*\))/).map((l) => l.trim().split(/\s+/)[0]).filter((c) => /^[a-z_]+$/.test(c) && !/^(unique|index|key|primary|constraint|check|foreign)$/i.test(c)));
}
function rig(file, rows) {
  const log = [];
  H.setPool({ log, async query(sql) { log.push(norm(sql)); return rows(norm(sql)); } });
  const before = H.routers.length;
  H.load(file);
  return { log, router: H.routers.slice(before)[0] };
}

const PERIOD_ROW = { id: 7, year: 1405, month: 8, issue_date: "1405/08/30", active_file: "a.xlsx", retiree_file: "r.xlsx", loan_file: "l.xlsx", updated_at: new Date("2026-11-01T10:00:00Z") };

exports["projection/periods: POST بدون loans_data (JSON حجیم) و GET /:id همراه آن؛ پاسخ مثل قبل"] = async () => {
  const { log, router } = rig("routes/periods.js", (sql) => {
    if (/^INSERT INTO periods/.test(sql)) return [{ insertId: 7 }];
    if (/FROM periods WHERE year = \? AND month = \?/.test(sql)) return [[{ ...PERIOD_ROW }]];
    if (/FROM periods WHERE id = \?/.test(sql)) return [[{ ...PERIOD_ROW, loans_data: { 101: [{ code: "710", v: 5 }] } }]];
    return [[]];
  });
  const post = await run(router.handlers["POST /"], { method: "POST", body: { year: 1405, month: 8 } });
  assert.strictEqual(post.status, 200);
  assert.deepStrictEqual(post.body, { id: 7, year: 1405, month: 8, issueDate: "1405/08/30", activeFile: "a.xlsx", retireeFile: "r.xlsx", loanFile: "l.xlsx", peopleCount: undefined, updatedAt: PERIOD_ROW.updated_at.toISOString() });
  const sel = log.find((s) => /FROM periods WHERE year/.test(s));
  assert.ok(!/\*/.test(sel) && !/loans_data/.test(sel), sel);

  const get = await run(router.handlers["GET /:id"], { method: "GET", params: { id: "7" } });
  assert.strictEqual(get.status, 200);
  assert.deepStrictEqual(get.body.loans, { 101: [{ code: "710", v: 5 }] });
  assert.strictEqual(get.body.activeFile, "a.xlsx");
  const sel2 = log.find((s) => /FROM periods WHERE id/.test(s));
  assert.ok(!/\*/.test(sel2) && /loans_data/.test(sel2), sel2);

  // همهٔ ستون‌ها در schema.sql هستند (نصب‌های قدیمی هم همین ستون‌های پایه را دارند)
  const cols = tableCols("schema.sql", "periods");
  for (const c of sel2.match(/SELECT (.*) FROM/)[1].split(",").map((x) => x.trim())) assert.ok(cols.has(c), `ستون ${c} در periods نیست`);
};

exports["projection/deceased: فهرست و جزئیات بدون snapshot؛ هر ستونی که head() می‌خواند انتخاب شده و در جدول هست"] = async () => {
  const full = { id: 3, code: "9001", first_name: "علی", last_name: "رضایی", father_name: "حسن", national_id: "0012345678", id_number: "12", birth_date: "1340/01/01",
    birth_place: "تهران", gender: "مرد", marital_status: "متاهل", employment_type: "رسمی", job_title: "آموزگار", workplace: "دبستان", education: "لیسانس", field_of_study: "ادبیات",
    bank_account: "123", shaba: "IR00", bank_name: "ملی", last_status: "بازنشسته", death_date: "1404/05/01", letter_date: "1404/05/10", docs_date: "1404/05/20", notes: "", created_by: "admin", created_at: new Date("2026-01-01T00:00:00Z") };
  const { log, router } = rig("routes/deceased.js", (sql) => {
    if (/FROM deceased (WHERE id = \? )?ORDER BY/.test(sql)) {
      // پاسخ ساختگی فقط ستون‌های انتخاب‌شده را برمی‌گرداند (مثل MySQL)
      const pick = sql.match(/^SELECT (.*?) FROM deceased/)[1].split(",").map((x) => x.trim());
      return [[Object.fromEntries(pick.map((c) => [c, full[c]]))]];
    }
    return [[]];
  });
  const list = await run(router.handlers["GET /"], { method: "GET" });
  assert.strictEqual(list.status, 200);
  const h = list.body.items[0];
  assert.strictEqual(h.firstName, "علی"); assert.strictEqual(h.fieldOfStudy, "ادبیات"); assert.strictEqual(h.docsDate, "1404/05/20"); assert.strictEqual(h.createdBy, "admin");
  for (const [k, v] of Object.entries(h)) assert.notStrictEqual(v, undefined, `فیلد ${k} خالی ماند (ستون انتخاب نشده)`);
  const sel = log.find((s) => /FROM deceased/.test(s));
  assert.ok(!/\*/.test(sel.split(" FROM ")[0]) && !/snapshot/.test(sel), sel);
  const cols = tableCols("server/ensureTables.js", "deceased");
  for (const c of sel.match(/^SELECT (.*?) FROM/)[1].split(",").map((x) => x.trim())) assert.ok(cols.has(c), `ستون ${c} در deceased نیست`);
};
