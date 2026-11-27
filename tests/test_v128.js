// v128: عضویت بدون مبلغ (عملیات وام و وام وفاق) + وضعیت «لغو شده» در گزارش وام‌ها
const assert = require("assert");
const H = require("./helpers");

const handlerOf = (file, key) => { const before = H.routers.length; H.load(file); return H.routers.slice(before).find((x) => x.handlers[key]).handlers[key]; };
const mkPool = (log) => {
  const q = async (sql, p) => { sql = String(sql).replace(/\s+/g, " "); log.push([sql, p]);
    if (/FROM personnel WHERE code|SELECT code FROM personnel/.test(sql)) return [[{ code: "1" }]];
    if (/INSERT/.test(sql)) return [{ insertId: 9 }];
    return [[]]; };
  const conn = { query: q, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {} };
  return { query: q, getConnection: async () => conn };
};
const body = (o) => ({ code: "1", kind: 3, date: "1405/09/01", amount: "", slipNo: "55", ...o });

exports["v128/عملیات وام: عضویت بدون مبلغ ثبت می‌شود (کل و مانده خالی)؛ افزایش سرمایه و تسویه همچنان مبلغ می‌خواهند"] = async () => {
  const post = handlerOf("routes/capitalIncrease.js", "POST /");
  const log = []; H.setPool(mkPool(log));
  const r = await H.run(post, { body: body(), user: { username: "t" } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.changeValue, null); assert.strictEqual(r.body.newCapital, null);
  const mc = log.find(([s]) => /INSERT INTO monthly_changes/.test(s));
  assert.ok(mc); const [, , , , total, inst, rem, action] = mc[1];
  assert.strictEqual(total, null); assert.strictEqual(rem, null); assert.strictEqual(action, 1); assert.ok(inst > 0, "قسط = سهم صندوق");
  assert.ok(!log.some(([s]) => /UPDATE loan_queue/.test(s)), "نوبت‌های در انتظار دست نمی‌خورند");
  for (const kind of [1, 2]) { const x = await H.run(post, { body: body({ kind }), user: { username: "t" } }); assert.strictEqual(x.status, 400, "kind " + kind); }
  const neg = await H.run(post, { body: body({ amount: "-5" }), user: { username: "t" } }); assert.strictEqual(neg.status, 400);
  const noSlip = await H.run(post, { body: body({ slipNo: "" }), user: { username: "t" } });   // عضویت: شمارهٔ فیش هم اختیاری
  assert.strictEqual(noSlip.status, 200, JSON.stringify(noSlip.body));
  const mc2 = log.filter(([s]) => /INSERT INTO monthly_changes/.test(s)).pop(); assert.strictEqual(mc2[1][8], "عضویت (بدون مبلغ)");
  for (const kind of [1, 2]) { const x = await H.run(post, { body: body({ kind, amount: "5,000,000", slipNo: "" }), user: { username: "t" } }); assert.strictEqual(x.status, 400, "فیش kind " + kind); }
  const withAmt = await H.run(post, { body: body({ amount: "30,000,000" }), user: { username: "t" } });
  assert.strictEqual(withAmt.status, 200); assert.strictEqual(withAmt.body.changeValue, 30000000);
};

exports["v128/وام وفاق: عضویت بدون مبلغ از اعتبارسنجی مبلغ رد می‌شود؛ بقیهٔ انواع ۴۰۰"] = async () => {
  const post = handlerOf("routes/vefagh.js", "POST /");
  H.setPool(mkPool([]));
  for (const kind of [1, 2]) { const x = await H.run(post, { body: body({ kind }), user: { username: "t" } }); assert.strictEqual(x.status, 400, "kind " + kind); }
  const m = await H.run(post, { body: body(), user: { username: "t" } });
  assert.notStrictEqual(m.status, 400, JSON.stringify(m.body));
  const m2 = await H.run(post, { body: body({ slipNo: "" }), user: { username: "t" } });   // بدون فیش هم از اعتبارسنجی رد می‌شود
  assert.notStrictEqual(m2.status, 400, JSON.stringify(m2.body));
  const k1 = await H.run(post, { body: body({ kind: 1, amount: "5,000,000", slipNo: "" }), user: { username: "t" } }); assert.strictEqual(k1.status, 400);   // (۴۰۹ فقط به‌خاطر تعریف‌نشدن «کد سرمایهٔ وفاق» در دیتابیس ساختگی است)
};

exports["v128/گزارش وام‌ها: status=cancelled فقط لغو شده‌ها؛ all = نوبت + دریافت‌شده"] = async () => {
  const get = handlerOf("routes/loanQueue.js", "GET /list");
  for (const [st, re] of [["cancelled", /lq\.status = 'cancelled'/], ["all", /lq\.status IN \('pending','received'\)/], ["pending", /lq\.status = 'pending'/]]) {
    const log = []; H.setPool({ async query(sql) { log.push(String(sql).replace(/\s+/g, " ")); return [[]]; } });
    const r = await H.run(get, { query: { status: st } });
    assert.strictEqual(r.status, 200, st); assert.ok(log.some((s) => re.test(s)), st);
  }
};

exports["v128/به‌روزرسانی پرسنل: «ثبت جدید» فایل پرسنل به دورهٔ فعال نسبت داده می‌شود؛ دورهٔ نامعتبر/نبودن ← بدون دوره"] = async () => {
  const post = handlerOf("routes/personnel.js", "POST /bulk-update");
  const run = async (periodId) => {
    const logs = [];
    const q = async (sql, p) => { sql = String(sql).replace(/\s+/g, " ");
      if (/^SELECT id FROM periods WHERE id/.test(sql)) return [p[0] === 5 ? [{ id: 5 }] : []];
      if (/^SELECT l\.code, l\.new_status FROM personnel_status_log/.test(sql)) return [[{ code: "901", new_status: "شاغل" }]];   // ۹۰۱ سابقهٔ شاغل دارد
      if (/^INSERT INTO personnel_status_log/.test(sql)) { logs.push(...p[0]); return [{}]; }
      if (/^INSERT INTO personnel /.test(sql)) return [{ affectedRows: 1 }];
      return [[]]; };
    const conn = { query: q, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {} };
    H.setPool({ query: q, getConnection: async () => conn });
    const r = await H.run(post, { body: { createMissing: true, periodId, people: [{ code: "900", firstName: "الف", lastName: "ب", active: "فعال" }, { code: "901", firstName: "ج", lastName: "د", active: "غیرفعال" }] } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body)); assert.strictEqual(r.body.created, 1); assert.strictEqual(r.body.restored, 1);
    return logs;
  };
  let logs = await run(5);
  // v130: فردِ تازهٔ «فعال» از فایل پرسنل لاگ نمی‌شود (وضعیت شاغل فقط از فایل حقوق شاغلین)؛ فقط «شاغل ← قطع رابطه» برای ۹۰۱ (سابقه‌دار، غیرفعال) ثبت می‌شود
  assert.deepStrictEqual(logs, [["901", "شاغل", "قطع رابطه", 5, "ثبت از فایل پرسنل"]]);
  assert.strictEqual((await run(99))[0][3], null);
  assert.strictEqual((await run(undefined))[0][3], null);
  // فردِ فعالِ تازه با وضعیت خالی ساخته می‌شود (نه شاغل)
  const ins = [];
  const q2 = async (sql, p) => { sql = String(sql).replace(/\s+/g, " ");
    if (/^INSERT INTO personnel /.test(sql)) { ins.push(p); return [{ affectedRows: 1 }]; }
    return [[]]; };
  H.setPool({ query: q2, getConnection: async () => ({ query: q2, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {} }) });
  const r2 = await H.run(post, { body: { createMissing: true, people: [{ code: "910", firstName: "الف", lastName: "ب", active: "فعال" }] } });
  assert.strictEqual(r2.body.createdActive, 1); assert.strictEqual(r2.body.created, 1);
  assert.ok(ins.length && !JSON.stringify(ins).includes("شاغل"), "وضعیت شاغل نباید از فایل پرسنل ست شود");
};

exports["v128/تاریخچهٔ تغییر وضعیت: منبع «فایل پرسنل» حتی با دورهٔ حقوقی؛ ثبت‌های دورهٔ ماه در همان ماه می‌آیند"] = async () => {
  const get = handlerOf("routes/statusHistory.js", "GET /");
  const row = (id, period_id, reason) => ({ id, code: String(id), old_status: "", new_status: "شاغل", changed_at: new Date("2026-11-25T10:00:00Z"), period_id, reason, note: "", first_name: "الف", last_name: "ب", national_id: "1", current_status: "شاغل" });
  H.setPool({ async query(sql) { sql = String(sql).replace(/\s+/g, " ");
    if (/FROM periods WHERE year/.test(sql)) return [[{ id: 5 }]];
    if (/WHERE l\.period_id IN/.test(sql)) return [[row(1, 5, "ثبت از فایل پرسنل"), row(2, 5, "")]];
    return [[]]; } });
  const r = await H.run(get, { query: { year: "1405", month: "8", kind: "new" } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const src = Object.fromEntries(r.body.items.map((x) => [x.code, x.source]));
  assert.deepStrictEqual(src, { 1: "فایل پرسنل", 2: "دورهٔ حقوقی" });
};
