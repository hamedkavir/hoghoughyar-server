// POST /api/personnel/import: حالت replace با ردیف مبهم (keyFix.skipped) ← قبل از هر INSERT/UPDATE/DELETE متوقف + Rollback + گزارش؛ merge و replace بدون ابهام بدون تغییر.
const assert = require("assert");
const H = require("./helpers");

const handlerOf = (file, key) => { const before = H.routers.length; H.load(file); return H.routers.slice(before).find((x) => x.handlers[key]).handlers[key]; };
const ADMIN = { isAdmin: true, permissions: [] };
const N1 = "1234567891", N2 = "9876543210";
const P = (code, nid) => ({ code, national_id: nid });

function mkDb(personnel) {
  const log = [], ev = [];
  const q = async (sql, p) => {
    sql = String(sql).replace(/\s+/g, " ").trim(); log.push(sql);
    if (/^SELECT code, national_id FROM personnel WHERE/.test(sql)) {
      const byNid = /national_id IN/.test(sql), nids = byNid ? p[0] : [], codes = byNid ? p[1] : p[0];
      return [personnel.filter((r) => nids.includes(r.national_id) || codes.includes(r.code))];
    }
    if (/^(INSERT|UPDATE|DELETE)/.test(sql)) return [{ affectedRows: 1 }];
    return [[]];
  };
  const conn = { query: q, beginTransaction: async () => { ev.push("begin"); }, commit: async () => { ev.push("commit"); }, rollback: async () => { ev.push("rollback"); }, release() { ev.push("release"); } };
  const writes = () => log.filter((s) => /^(INSERT|UPDATE|DELETE)/.test(s));
  return { log, ev, writes, pool: { query: q, getConnection: async () => conn } };
}
const body = (mode, extra = []) => ({ mode, people: [{ code: "11110009", firstName: "الف", lastName: "ب", nationalId: N2 }, ...extra] });
const mkAmbig = () => ({ code: "1234567", firstName: "علی", lastName: "احمدی", nationalId: N1 });   // آبجکت تازه: remapPeopleCodes درجا تغییر می‌دهد   // N1 مال دو فرد در personnel
const twoWithN1 = () => [P("11110001", N1), P("55550005", N1)];

exports["import replace/ردیف مبهم: ۴۰۹ + Rollback؛ هیچ INSERT/UPDATE/DELETE اجرا نمی‌شود و علت و تعداد گزارش می‌شود"] = async () => {
  const db = mkDb(twoWithN1()); H.setPool(db.pool);
  const post = handlerOf("routes/personnel.js", "POST /import");
  const r = await H.run(post, { user: ADMIN, body: body("replace", [mkAmbig()]) });
  assert.strictEqual(r.status, 409);
  assert.strictEqual(r.body.error, "ambiguous_rows");
  assert.strictEqual(r.body.ambiguousCount, 1);
  assert.deepStrictEqual(r.body.reasons, { duplicate_nid: 1 });
  assert.deepStrictEqual(r.body.ambiguous.map((x) => [x.code, x.nid, x.reason]), [["1234567", N1, "duplicate_nid"]]);
  assert.match(r.body.message, /هیچ پرسنلی حذف یا تغییر نکرد/);
  assert.deepStrictEqual(db.writes(), [], "هیچ نوشتنی نباید انجام شود: " + db.writes().join(" | "));
  assert.deepStrictEqual(db.ev, ["begin", "rollback", "release"], "Rollback، بدون Commit");
};

exports["import replace/چند ردیف مبهم با علت‌های متفاوت: تعداد هر علت جدا گزارش می‌شود و باز هم هیچ نوشتنی نیست"] = async () => {
  const db = mkDb(twoWithN1()); H.setPool(db.pool);
  const post = handlerOf("routes/personnel.js", "POST /import");
  const extra = [mkAmbig(), { code: "7654321", firstName: "الف", lastName: "ب", nationalId: "5599865691" }, { code: "7654321", firstName: "ج", lastName: "د", nationalId: "1111111111" }];
  const r = await H.run(post, { user: ADMIN, body: body("replace", extra) });
  assert.strictEqual(r.status, 409);
  assert.strictEqual(r.body.ambiguousCount, 3);
  assert.deepStrictEqual(r.body.reasons, { duplicate_nid: 1, same_code_different_nid: 2 });
  assert.deepStrictEqual(db.writes(), []);
  assert.ok(!db.ev.includes("commit"));
};

exports["import replace/بدون ابهام: مثل قبل ← درج/به‌روزرسانی، حذفِ کسانی که در فایل نیستند و Commit"] = async () => {
  // کد غیر ۸ رقمی با کد ملیِ یکتا به فرد موجود وصل می‌شود (ابهام نیست)
  const db = mkDb([P("11110001", N1)]); H.setPool(db.pool);
  const post = handlerOf("routes/personnel.js", "POST /import");
  const r = await H.run(post, { user: ADMIN, body: body("replace", [mkAmbig()]) });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.ok, true);
  assert.deepStrictEqual(r.body.codeFixes, [{ from: "1234567", to: "11110001", nid: N1 }]);
  assert.strictEqual(db.writes().filter((s) => /^INSERT INTO personnel/.test(s)).length, 2);
  assert.strictEqual(db.writes().filter((s) => /^DELETE FROM personnel WHERE code NOT IN/.test(s)).length, 1, "حذف حالت replace انجام می‌شود");
  assert.deepStrictEqual(db.ev, ["begin", "commit", "release"]);
};

exports["import merge/با ردیف مبهم: بدون تغییر رفتار ← ردیف مبهم نوشته نمی‌شود و گزارش می‌شود، بقیه ثبت می‌شوند، حذفی نیست، Commit"] = async () => {
  const db = mkDb(twoWithN1()); H.setPool(db.pool);
  const post = handlerOf("routes/personnel.js", "POST /import");
  const r = await H.run(post, { user: ADMIN, body: body("merge", [mkAmbig()]) });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.body.badCodes.map((x) => [x.code, x.skipped, x.reason]), [["1234567", true, "duplicate_nid"]]);
  assert.deepStrictEqual(r.body.codeFixes, []);
  const ins = db.writes().filter((s) => /^INSERT INTO personnel/.test(s));
  assert.strictEqual(ins.length, 1, "فقط ردیف سالم");
  assert.ok(!db.writes().some((s) => /^DELETE/.test(s)));
  assert.deepStrictEqual(db.ev, ["begin", "commit", "release"]);
  // حالت پیش‌فرض (بدون mode) هم merge است
  const db2 = mkDb(twoWithN1()); H.setPool(db2.pool);
  const r2 = await H.run(post, { user: ADMIN, body: { people: body("merge", [mkAmbig()]).people } });
  assert.strictEqual(r2.status, 200); assert.ok(!db2.writes().some((s) => /^DELETE/.test(s)));
};
