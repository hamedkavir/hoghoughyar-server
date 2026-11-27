// v131: کد غیر ۸ رقمی ← کد ملی ملاک است؛ افزودن/حذف دستی پرسنل فقط برای مدیر
const assert = require("assert");
const H = require("./helpers");
const { isStandardCode, personKey, mapNonStandardCodes, remapPeopleCodes } = require("../server/personnelKey");
const { syncPersonnelFromPeriod } = require("../server/personnelSync");

const handlerOf = (file, key) => { const before = H.routers.length; H.load(file); return H.routers.slice(before).find((x) => x.handlers[key]).handlers[key]; };
const NID = "5599865691";

// دیتابیس ساختگی: personnel فعلی (با کد ملی)، مسیرهای بررسی/درج
function mkDb({ personnel = [], related = {}, people = 0 } = {}) {
  const log = [];
  const q = async (sql, p) => {
    sql = String(sql).replace(/\s+/g, " "); log.push([sql, p]);
    if (/^SELECT code, national_id FROM personnel WHERE national_id IN/.test(sql)) return [personnel.filter((r) => p[0].includes(r.national_id)).map((r) => ({ code: r.code, national_id: r.national_id }))];
    if (/^SELECT first_name, last_name FROM personnel WHERE code = \?/.test(sql)) return [personnel.filter((r) => r.code === p[0])];
    if (/^SELECT code, first_name, last_name FROM personnel WHERE national_id = \?/.test(sql)) return [personnel.filter((r) => r.national_id === p[0])];
    const m = /^SELECT COUNT\(\*\) AS c FROM (\w+) WHERE code = \?/.exec(sql);
    if (m) return [[{ c: m[1] === "people" ? people : (related[m[1]] || 0) }]];
    if (/^DELETE FROM personnel_status_log/.test(sql)) return [{ affectedRows: 2 }];
    return [{ affectedRows: 1 }];
  };
  const conn = { query: q, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {} };
  return { log, pool: { query: q, getConnection: async () => conn } };
}
const ADMIN = { isAdmin: true, permissions: [] }, USER = { isAdmin: false, permissions: ["personnel"] };

exports["v131/کد استاندارد: ۸ رقم یا ۸ رقم-کد ملی؛ کمتر/بیشتر/حرف غیر استاندارد است (ارقام فارسی هم)"] = async () => {
  for (const c of ["12345678", "۱۲۳۴۵۶۷۸", "87287060-4579282248"]) assert.ok(isStandardCode(c), c);
  for (const c of ["394927723", "1234567", "", "12345678-12", "ab123456", "123456789012"]) assert.ok(!isStandardCode(c), c);
};

exports["v131/کد غیر ۸ رقمی با کد ملی به فرد موجود وصل می‌شود؛ بدون فرد هم‌کدملی دست‌نخورده و گزارش می‌شود"] = async () => {
  const db = mkDb({ personnel: [{ code: "12345678", national_id: NID, first_name: "فاطمه", last_name: "رستمی" }] });
  const m = await mapNonStandardCodes(db.pool, [{ code: "394927723", nid: NID }, { code: "1234", nid: "1111111111" }, { code: "11111111", nid: NID }]);
  // کلید Map جفتِ (کد در فایل، کد ملی) است، نه خودِ کدِ نامعتبر (نگاه کنید به test_personnel_key.js)
  assert.deepStrictEqual([...m.entries()], [[personKey("394927723", NID), { code: "12345678", nid: NID, from: "394927723" }]]);
  const people = [{ code: "394927723", nationalId: NID }, { code: "1234", nationalId: "1111111111" }, { code: "11111111", nationalId: "" }];
  const r = await remapPeopleCodes(db.pool, people);
  assert.deepStrictEqual(people.map((p) => p.code), ["12345678", "1234", "11111111"]);
  assert.deepStrictEqual(r.fixed, [{ from: "394927723", to: "12345678", nid: NID }]);
  assert.deepStrictEqual(r.unmatched, [{ code: "1234", nid: "1111111111" }]);
};

exports["v131/sync دوره: بازنشستهٔ با کد ۹ رقمی به همان فرد (کد ملی) وصل می‌شود؛ ردیف تازه/لاگ جدید/قطع رابطه‌ی اشتباه ساخته نمی‌شود"] = async () => {
  const inserted = [], logRows = [], terminated = [];
  const q = async (sql, p) => {
    sql = String(sql).replace(/\s+/g, " ");
    if (/FROM periods WHERE id/.test(sql)) return [[{ active_file: "a", retiree_file: "r" }]];
    if (/kind = 'active'/.test(sql)) return [[]];
    if (/kind = 'retiree'/.test(sql)) return [[{ code: "394927723", name: "فاطمه رستمی", national_id: NID, data: JSON.stringify({ heir: 0 }) }]];
    if (/^SELECT code, national_id FROM personnel WHERE national_id IN/.test(sql)) return [[{ code: "12345678", national_id: NID }]];
    if (/^SELECT code, status FROM personnel WHERE code IN/.test(sql)) return [p.filter((c) => c === "12345678").map((c) => ({ code: c, status: "بازنشسته" }))];
    if (/^SELECT code, first_name/.test(sql)) return [[]];
    if (/code NOT IN/.test(sql)) { assert.ok(p.includes("12345678"), "فرد وصل‌شده نباید قطع رابطه شود"); return [[]]; }
    if (/^INSERT INTO personnel_status_log/.test(sql)) { logRows.push(...p[0]); return [{}]; }
    if (/^INSERT INTO personnel /.test(sql)) { inserted.push(p[0]); return [{ affectedRows: 1 }]; }
    return [{}];
  };
  const r = await syncPersonnelFromPeriod({ query: q }, 9);
  assert.deepStrictEqual(inserted, ["12345678"], "فقط روی کد درست upsert می‌شود");
  assert.deepStrictEqual(logRows, [], "وضعیت عوض نشده ← بدون لاگ");
  assert.deepStrictEqual(r.codeFixes, [{ from: "394927723", to: "12345678", nid: NID }]);
  assert.deepStrictEqual(r.badCodes, []);
};

exports["v131/افزودن دستی: غیرمدیر ۴۰۳؛ کد نامعتبر/کد ملی نامعتبر ۴۰۰؛ تکراری ۴۰۹؛ مدیر ← ۲۰۱ با لاگ «ثبت دستی»"] = async () => {
  const post = handlerOf("routes/personnel.js", "POST /");
  const body = { code: "12345678", firstName: "الف", lastName: "ب", nationalId: NID, status: "شاغل" };
  const db = mkDb({ personnel: [{ code: "99999999", national_id: "0012345678", first_name: "ج", last_name: "د" }] });
  H.setPool(db.pool);
  assert.strictEqual((await H.run(post, { user: USER, body })).status, 403);
  assert.strictEqual((await H.run(post, { user: ADMIN, body: { ...body, code: "394927723" } })).status, 400);
  assert.strictEqual((await H.run(post, { user: ADMIN, body: { ...body, nationalId: "123" } })).status, 400);
  assert.strictEqual((await H.run(post, { user: ADMIN, body: { ...body, status: "نامعتبر" } })).status, 400);
  assert.strictEqual((await H.run(post, { user: ADMIN, body: { ...body, code: "99999999" } })).status, 409);
  assert.strictEqual((await H.run(post, { user: ADMIN, body: { ...body, nationalId: "0012345678" } })).status, 409);
  assert.ok(!db.log.some(([s]) => /^INSERT/.test(s)), "تا اینجا چیزی درج نشده");
  const r = await H.run(post, { user: ADMIN, body });
  assert.strictEqual(r.status, 201); assert.strictEqual(r.body.code, "12345678");
  const ins = db.log.find(([s]) => /^INSERT INTO personnel \(/.test(s));
  assert.deepStrictEqual(ins[1].slice(0, 5), ["12345678", "الف", "ب", NID, "شاغل"]);
  const lg = db.log.find(([s]) => /^INSERT INTO personnel_status_log/.test(s));
  assert.deepStrictEqual(lg[1], ["12345678", "شاغل"]); assert.match(lg[0], /'ثبت دستی'/);
};

exports["v131/حذف دستی: غیرمدیر ۴۰۳؛ نبودن ۴۰۴؛ دارای وام/مساعده ... ۴۰۹ بدون حذف؛ بدون سابقه ← حذف فرد و لاگ‌هایش"] = async () => {
  const del = handlerOf("routes/personnel.js", "DELETE /:code");
  const person = [{ code: "394927723", national_id: NID, first_name: "فاطمه", last_name: "رستمی" }];
  let db = mkDb({ personnel: person }); H.setPool(db.pool);
  assert.strictEqual((await H.run(del, { user: USER, params: { code: "394927723" } })).status, 403);
  assert.strictEqual((await H.run(del, { user: ADMIN, params: { code: "00000000" } })).status, 404);
  db = mkDb({ personnel: person, related: { advances: 2, loan_queue: 1 } }); H.setPool(db.pool);
  const blocked = await H.run(del, { user: ADMIN, params: { code: "394927723" } });
  assert.strictEqual(blocked.status, 409); assert.deepStrictEqual(blocked.body.related.map((x) => x.count), [1, 2]);
  assert.ok(!db.log.some(([s]) => /^DELETE/.test(s)), "با سابقه حذف نمی‌شود");
  db = mkDb({ personnel: person, people: 1 }); H.setPool(db.pool);
  const ok = await H.run(del, { user: ADMIN, params: { code: "394927723" } });
  assert.strictEqual(ok.status, 200); assert.strictEqual(ok.body.payslipRows, 1); assert.strictEqual(ok.body.statusLogDeleted, 2);
  const dels = db.log.filter(([s]) => /^DELETE/.test(s)).map(([s]) => s);
  assert.deepStrictEqual(dels, ["DELETE FROM personnel_status_log WHERE code = ?", "DELETE FROM personnel WHERE code = ?"]);
};
