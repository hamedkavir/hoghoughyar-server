// حالت چندفرایندی (چند Node روی یک MySQL) — نسخهٔ ۱۲۳، بند ۴۷ PLAN.md
// «فرایند» در این تست‌ها = یک نمونهٔ جدا از ماژول (با حافظهٔ خودش) که با فرایندهای دیگر فقط یک دیتابیس ساختگیِ مشترک دارد.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const H = require("./helpers");

const SRV = H.SRV;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(pred, label, ms = 3000) {
  const t0 = Date.now();
  while (!pred()) { if (Date.now() - t0 > ms) throw new Error("منتظر شرط ماندیم: " + label); await sleep(5); }
}
const lockOf = (name) => "payslip:" + name;
// اگر منطق خراب شود، عملیاتِ منتظرِ دروازه ممکن است هرگز تمام نشود؛ با مهلت، تست به‌جای معلق‌ماندن شکست می‌خورد
// تایمر عمداً unref نیست و پس از تمام‌شدن پاک می‌شود: اگر عملیات واقعاً معلق بماند، همین تایمر شکست را گزارش می‌کند (نه خروج بی‌صدای Node)
const within = (promise, label, ms = 2000) => { let t; return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error("مهلت تمام شد (عملیات معلق ماند): " + label)), ms); })]).finally(() => clearTimeout(t)); };

// ---------------------------------------------------------------------------- dbLock
const fakeConn = (impl) => { const calls = { queries: [], released: 0, destroyed: 0 }; return { calls, async query(sql, p) { calls.queries.push([String(sql), p]); return impl(String(sql), p); }, release() { calls.released++; }, destroy() { calls.destroyed++; } }; };

exports["بند ۴۷/dbLock: tryAcquire نتیجهٔ GET_LOCK را به acquired/busy/unavailable ترجمه می‌کند و نام را با پیشوند می‌فرستد"] = async () => {
  const { tryAcquire } = H.load("dbLock.js");
  const cases = [[1, "acquired"], ["1", "acquired"], [1n, "acquired"], [0, "busy"], ["0", "busy"], [0n, "busy"], [null, "unavailable"], [undefined, "unavailable"], ["x", "unavailable"]];
  for (const [ok, want] of cases) assert.strictEqual(await tryAcquire(fakeConn(() => [[{ ok }]]), "backup", 0), want, String(ok));
  assert.strictEqual(await tryAcquire(fakeConn(() => [[]]), "backup"), "unavailable", "ردیف خالی");
  assert.strictEqual(await tryAcquire(fakeConn(() => { throw new Error("ER_LOCK_DEADLOCK"); }), "backup"), "unavailable", "خطا ← fail-open");
  const c = fakeConn(() => [[{ ok: 1 }]]);
  await tryAcquire(c, "backup", 7);
  assert.deepStrictEqual(c.calls.queries[0], ["SELECT GET_LOCK(?, ?) AS ok", ["payslip:backup", 7]]);
  for (const bad of [-5, NaN, "abc", undefined]) { const d = fakeConn(() => [[{ ok: 1 }]]); await tryAcquire(d, "x", bad); assert.strictEqual(d.calls.queries[0][1][1], 0, "مهلت نامعتبر ← ۰: " + bad); }
};

const never = () => new Promise(() => {});
const captureErrors = async (fn) => { const orig = console.error, lines = []; console.error = (...a) => lines.push(a.map(String).join(" ")); try { await fn(lines); } finally { console.error = orig; } };

exports["بند ۴۷/dbLock.finish: قفل گرفته‌شده آزاد و اتصال برگردانده می‌شود؛ شکست یا مهلتِ آزادسازی ← اتصال destroy"] = async () => {
  const { tryAcquire, finish } = H.load("dbLock.js");
  const ok = fakeConn((sql) => [[{ ok: 1, r: 1 }]]);
  assert.strictEqual(await tryAcquire(ok, "backup"), "acquired");
  await finish(ok, "backup");
  assert.deepStrictEqual(ok.calls.queries.map((q) => q[0]), ["SELECT GET_LOCK(?, ?) AS ok", "SELECT RELEASE_LOCK(?)"]);
  assert.deepStrictEqual([ok.calls.released, ok.calls.destroyed], [1, 0]);

  const brokenRelease = fakeConn((sql) => { if (/RELEASE_LOCK/.test(sql)) throw new Error("lost connection"); return [[{ ok: 1 }]]; });
  await tryAcquire(brokenRelease, "backup");
  await finish(brokenRelease, "backup");
  assert.deepStrictEqual([brokenRelease.calls.released, brokenRelease.calls.destroyed], [0, 1], "آزادسازی شکست خورد ← destroy نه release");

  const hungRelease = fakeConn((sql) => (/RELEASE_LOCK/.test(sql) ? never() : [[{ ok: 1 }]]));
  await tryAcquire(hungRelease, "backup");
  const t0 = Date.now();
  await finish(hungRelease, "backup", { timeoutMs: 30 });
  assert.ok(Date.now() - t0 < 1500, "آزادسازیِ معلق نباید بی‌پایان منتظر بماند");
  assert.deepStrictEqual([hungRelease.calls.released, hungRelease.calls.destroyed], [0, 1], "مهلت آزادسازی ← destroy");
};

exports["بند ۴۷/dbLock.finish: نتیجهٔ نامطمئنِ GET_LOCK ← اتصال destroy (شاید MySQL قفل را داده باشد)؛ busy یا بدون تلاش ← فقط release"] = async () => {
  const { tryAcquire, finish } = H.load("dbLock.js");
  for (const [label, impl] of [["خطا", () => { throw new Error("socket hang up"); }], ["NULL", () => [[{ ok: null }]]], ["پاسخ نامفهوم", () => [[{ ok: "maybe" }]]], ["ردیف خالی", () => [[]]], ["معلق", never]]) {
    const c = fakeConn(impl);
    assert.strictEqual(await tryAcquire(c, "backup", 0, { timeoutMs: 30 }), "unavailable", label);
    await finish(c, "backup");
    assert.deepStrictEqual([c.calls.released, c.calls.destroyed], [0, 1], `${label}: اتصال باید destroy شود`);
    assert.ok(!c.calls.queries.some((q) => /RELEASE_LOCK/.test(q[0])), `${label}: برای اتصال نامطمئن RELEASE_LOCK لازم نیست`);
  }
  const busy = fakeConn(() => [[{ ok: 0 }]]);
  assert.strictEqual(await tryAcquire(busy, "backup"), "busy");
  await finish(busy, "backup");
  assert.deepStrictEqual([busy.calls.released, busy.calls.destroyed], [1, 0]);
  assert.ok(!busy.calls.queries.some((q) => /RELEASE_LOCK/.test(q[0])), "busy: قفلی در دست ما نیست");

  const idle = fakeConn(() => [[]]);
  await finish(idle, "backup");
  assert.deepStrictEqual([idle.calls.released, idle.calls.destroyed, idle.calls.queries.length], [1, 0, 0]);
  await finish(null, "backup");                                   // اتصال تهی هم نباید خطا بدهد
  const noDestroy = { async query() { throw new Error("x"); }, released: 0, release() { this.released++; } };
  await tryAcquire(noDestroy, "backup");
  await finish(noDestroy, "backup");                              // اتصال بدون destroy ← به release برمی‌گردد، خطا نمی‌دهد
  assert.strictEqual(noDestroy.released, 1);
};

exports["بند ۴۷/dbLock.finish: وضعیت قفل مخصوص همان اتصال و همان نام است و پس از finish پاک می‌شود"] = async () => {
  const { tryAcquire, finish } = H.load("dbLock.js");
  const a = fakeConn(() => [[{ ok: 1, r: 1 }]]), b = fakeConn(() => [[]]);
  await tryAcquire(a, "backup");
  await finish(b, "backup");                                      // اتصال دیگر قفلی ندارد ← فقط release
  assert.deepStrictEqual([b.calls.released, b.calls.queries.length], [1, 0]);
  await finish(a, "other");                                       // نام دیگر ← چیزی آزاد نمی‌شود
  assert.ok(!a.calls.queries.some((q) => /RELEASE_LOCK/.test(q[0])));
  a.calls.released = 0;
  await finish(a, "backup");                                      // نام درست ← RELEASE_LOCK
  assert.ok(a.calls.queries.some((q) => /RELEASE_LOCK/.test(q[0])));
  a.calls.queries.length = 0; a.calls.released = 0;
  await finish(a, "backup");                                      // وضعیت پس از finish پاک شده؛ بار دوم RELEASE_LOCK نمی‌زند
  assert.strictEqual(a.calls.queries.length, 0);
};

exports["بند ۴۷/dbLock.acquireOrThrow: fail-closed — فقط acquired برمی‌گردد؛ busy ← ۴۰۹؛ خطا/NULL/نامفهوم/مهلت ← ۵۰۳ با پیام عمومی و علت فنی فقط در لاگ"] = async () => {
  const { acquireOrThrow } = H.load("dbLock.js");
  const msgs = { busyMessage: "BUSY-MSG", unavailableMessage: "UNAVAILABLE-MSG" };
  const good = fakeConn(() => [[{ ok: 1 }]]);
  assert.strictEqual(await acquireOrThrow(good, "backup", { waitSec: 3, ...msgs }), undefined);
  assert.deepStrictEqual(good.calls.queries[0], ["SELECT GET_LOCK(?, ?) AS ok", ["payslip:backup", 3]]);

  await assert.rejects(acquireOrThrow(fakeConn(() => [[{ ok: 0 }]]), "backup", msgs),
    (e) => e.name === "UserError" && e.status === 409 && e.error === "busy" && e.expose === true && e.message === "BUSY-MSG");

  await captureErrors(async (logged) => {
    const bad = [() => { throw new Error("ER_LOCK_DEADLOCK secret-host-10.0.0.9"); }, () => [[{ ok: null }]], () => [[{ ok: undefined }]], () => [[{ ok: "maybe" }]], () => [[{ ok: 2 }]], () => [[{ ok: -1 }]], () => [[]], () => [], () => ({})];
    for (const [i, impl] of bad.entries()) {
      await assert.rejects(acquireOrThrow(fakeConn(impl), "backup", msgs),
        (e) => e.name === "UserError" && e.status === 503 && e.error === "lock_unavailable" && e.expose === true && e.message === "UNAVAILABLE-MSG" && !/secret-host|ER_/.test(e.message), `حالت ${i}`);
    }
    assert.ok(logged.some((l) => /secret-host-10\.0\.0\.9/.test(l)), "علت فنی باید در لاگ بماند");
    assert.strictEqual(logged.length, bad.length, "برای هر شکست یک لاگ");
  });

  await captureErrors(async (logged) => {
    const t0 = Date.now();
    await assert.rejects(acquireOrThrow(fakeConn(never), "backup", { ...msgs, timeoutMs: 30 }), (e) => e.status === 503 && e.error === "lock_unavailable");
    assert.ok(Date.now() - t0 < 1500, "GET_LOCK معلق باید با مهلت سمت برنامه رد شود");
    assert.ok(logged.some((l) => /مهلت/.test(l)), "علت مهلت در لاگ");
  });

  await captureErrors(async () => {
    const dflt = await acquireOrThrow(fakeConn(() => [[{ ok: 1 }]]), "x").then(() => "ok");        // پیام‌های پیش‌فرض
    assert.strictEqual(dflt, "ok");
    await assert.rejects(acquireOrThrow(fakeConn(() => [[{ ok: 0 }]]), "x"), (e) => e.status === 409 && e.message.length > 10);
    await assert.rejects(acquireOrThrow(fakeConn(() => [[{ ok: null }]]), "x"), (e) => e.status === 503 && e.message.length > 10);
  });
};

// ---------------------------------------------------------------------------- پشتیبان بین دو فرایند
// سرور MySQL ساختگی: قفل‌های نام‌دار مشترک بین همهٔ نشست‌ها (هر getConnection = یک نشست)؛ قفل با destroy اتصال آزاد می‌شود ولی با release (برگشت به استخر) نه
function makeServer() {
  const srv = { locks: new Map(), nextId: 1, log: [], conns: [], gate: null, failRelease: false, failGetLock: false, lockMode: "ok", failInsertOn: null, streamError: false,
    tables: { periods: [{ id: 1, year: 1405 }], people: [{ id: 1, code: "1" }, { id: 2, code: "2" }], personnel: [{ code: "p1", first_name: "الف" }], users: [{ id: 1, username: "admin", is_admin: 1, active: 1 }] },
    cols: { periods: ["id", "year"], people: ["id", "code"], personnel: ["code", "first_name"], users: ["id", "username", "is_admin", "active"] } };
  const newConn = () => {
    const id = srv.nextId++; const c = { id, released: 0, destroyed: false };
    c.query = async (sql, p) => {
      sql = String(sql).replace(/\s+/g, " ").trim(); srv.log.push(`#${id} ${sql}`);
      if (/^SELECT GET_LOCK/.test(sql)) {
        // حالت‌های خطای قفل: throw | null | garbage | empty | hang | grantThenThrow (MySQL قفل را می‌دهد ولی پاسخ به برنامه نمی‌رسد)
        if (srv.failGetLock || srv.lockMode === "throw") throw new Error("ER_LOCK_WAIT_TIMEOUT secret-host-10.0.0.9");
        if (srv.lockMode === "null") return [[{ ok: null }]];
        if (srv.lockMode === "garbage") return [[{ ok: "maybe" }]];
        if (srv.lockMode === "empty") return [[]];
        if (srv.lockMode === "hang") return new Promise(() => {});
        if (srv.lockMode === "grantThenThrow") { srv.locks.set(p[0], id); throw new Error("connection lost"); }
        const owner = srv.locks.get(p[0]);
        if (owner === undefined || owner === id) { srv.locks.set(p[0], id); return [[{ ok: 1 }]]; }
        return [[{ ok: 0 }]];
      }
      if (/^SELECT RELEASE_LOCK/.test(sql)) {
        if (srv.failRelease) throw new Error("lost connection");
        if (srv.locks.get(p[0]) === id) { srv.locks.delete(p[0]); return [[{ r: 1 }]]; }
        return [[{ r: 0 }]];
      }
      if (/information_schema\.TABLES/.test(sql)) return [Object.keys(srv.tables).map((name) => ({ name }))];
      if (/information_schema\.COLUMNS/.test(sql)) return [(srv.cols[p[0]] || []).map((name) => ({ name }))];
      if (/^(START TRANSACTION|COMMIT|ROLLBACK|SET FOREIGN_KEY_CHECKS)/.test(sql)) return [{}];
      let m;
      if ((m = sql.match(/^DELETE FROM `(\w+)`$/))) { srv.tables[m[1]] = []; return [{}]; }
      if ((m = sql.match(/^INSERT INTO `(\w+)` \((.*)\) VALUES \?$/))) {
        if (srv.failInsertOn === m[1]) throw new Error("ER_DISK_FULL secret-host-10.0.0.9");
        const keys = m[2].split(",").map((x) => x.replace(/`/g, ""));
        for (const row of p[0]) srv.tables[m[1]].push(Object.fromEntries(keys.map((k, i) => [k, row[i]])));
        return [{}];
      }
      throw new Error("unhandled sql: " + sql);
    };
    c.connection = { query: ({ sql }) => ({ stream: () => (async function* () {
      const t = /FROM `(\w+)`/.exec(sql)[1];
      if (srv.gate) await srv.gate;
      if (srv.streamError) throw new Error("ER_NET_READ_ERROR secret-host-10.0.0.9");
      for (const r of srv.tables[t]) yield r;
    })() }) };
    c.beginTransaction = async () => {}; c.commit = async () => {}; c.rollback = async () => {};
    c.release = () => { c.released++; };
    c.destroy = () => { c.destroyed = true; for (const [k, v] of [...srv.locks]) if (v === id) srv.locks.delete(k); };
    srv.conns.push(c);
    return c;
  };
  const pool = () => { const own = newConn(); return { async getConnection() { return newConn(); }, query: (s, p) => own.query(s, p) }; };
  return { srv, pool };
}
const readNdjson = (file) => zlib.gunzipSync(fs.readFileSync(file)).toString("utf8").trim().split("\n").map((l) => JSON.parse(l));
const withBackupDir = async (fn) => {
  const prev = process.env.BACKUP_DIR, dir = fs.mkdtempSync(path.join(os.tmpdir(), "bk-mp-"));
  process.env.BACKUP_DIR = dir;
  try { await fn(dir); } finally { if (prev === undefined) delete process.env.BACKUP_DIR; else process.env.BACKUP_DIR = prev; fs.rmSync(dir, { recursive: true, force: true }); }
};
const gate = () => { let open; const p = new Promise((r) => { open = r; }); return { p, open }; };

exports["بند ۴۷/پشتیبان: تا وقتی فرایند A پشتیبان می‌گیرد، فرایند B با ۴۰۹ رد می‌شود و هیچ فایل موقتی نمی‌سازد؛ پس از پایان A اجازه دارد"] = async () => withBackupDir(async (dir) => {
  const { srv, pool } = makeServer();
  const A = H.load("backup.js")(pool()), B = H.load("backup.js")(pool());
  const g = gate(); srv.gate = g.p;
  const pa = A.createBackup("manual");
  await until(() => srv.locks.get(lockOf("backup")) !== undefined && fs.readdirSync(dir).some((f) => f.endsWith(".tmp")), "A قفل و فایل موقت");
  await assert.rejects(within(B.createBackup("manual"), "B.createBackup"), (e) => e.status === 409 && e.error === "busy" && e.expose === true && /فرایند دیگر/.test(e.message), "B باید busy بگیرد");
  assert.strictEqual(fs.readdirSync(dir).filter((f) => f.endsWith(".tmp")).length, 1, "فقط فایل موقت A");
  g.open(); srv.gate = null;
  const infoA = await pa;
  assert.strictEqual(srv.locks.size, 0, "قفل پس از پایان A آزاد است");
  const infoB = await B.createBackup("manual");
  assert.ok(infoA.name && infoB.name);
  assert.strictEqual(fs.readdirSync(dir).filter((f) => f.endsWith(".tmp")).length, 0);
  const lines = readNdjson(path.join(dir, infoB.name));
  assert.ok(lines[0].$meta && lines[lines.length - 1].$end, "فایل کامل است");
  assert.deepStrictEqual(lines[lines.length - 1].$end.counts, { periods: 1, people: 2, personnel: 1, users: 1 });
});

exports["بند ۴۷/پشتیبان: بازیابی در فرایند B تا وقتی A پشتیبان می‌گیرد رد می‌شود و هیچ DELETE/INSERT اجرا نمی‌کند"] = async () => withBackupDir(async (dir) => {
  const { srv, pool } = makeServer();
  const A = H.load("backup.js")(pool()), B = H.load("backup.js")(pool());
  const seed = await A.createBackup("manual");      // یک فایل معتبر برای بازیابی
  const before = JSON.stringify(srv.tables), logLen = srv.log.length;
  const g = gate(); srv.gate = g.p;
  const pa = A.createBackup("auto");
  await until(() => srv.locks.get(lockOf("backup")) !== undefined, "A قفل را بگیرد");
  await assert.rejects(within(B.restoreFromFile(seed.name, { safety: false }), "B.restoreFromFile"), (e) => e.status === 409 && e.error === "busy" && e.expose === true);
  assert.strictEqual(JSON.stringify(srv.tables), before, "دیتابیس نباید تغییر کند");
  assert.ok(!srv.log.slice(logLen).some((l) => /DELETE FROM|INSERT INTO/.test(l)), "نباید DELETE/INSERT اجرا شود");
  g.open(); srv.gate = null; await pa;
  assert.strictEqual(srv.locks.size, 0);
});

exports["بند ۴۷/پشتیبان: بازیابی موفق قفل را آزاد می‌کند و اتصال سالم به استخر برمی‌گردد (destroy نمی‌شود)"] = async () => withBackupDir(async () => {
  const { srv, pool } = makeServer();
  const A = H.load("backup.js")(pool());
  const seed = await A.createBackup("manual");
  srv.tables.people = [{ id: 9, code: "z" }];
  const r = await A.restoreFromFile(seed.name, { safety: false });
  assert.deepStrictEqual(r.tables, { periods: 1, people: 2, personnel: 1, users: 1 });
  assert.deepStrictEqual(srv.tables.people.map((x) => x.code), ["1", "2"]);
  assert.strictEqual(srv.locks.size, 0, "قفل آزاد نشد");
  const restoreConn = srv.conns[srv.conns.length - 1];
  assert.ok(restoreConn.released === 1 && !restoreConn.destroyed, "اتصال باید release شود");
  // بازیابی دوم هم ممکن است (busy داخلی بازنشانی شده)
  await A.restoreFromFile(seed.name, { safety: false });
});

exports["بند ۴۷/پشتیبان: خطا در میانهٔ پشتیبان قفل را آزاد، فایل موقت را پاک و busy را بازنشانی می‌کند"] = async () => withBackupDir(async (dir) => {
  const { srv, pool } = makeServer();
  const A = H.load("backup.js")(pool());
  srv.streamError = true;
  await assert.rejects(A.createBackup("manual"), /ER_NET_READ_ERROR/);
  assert.strictEqual(srv.locks.size, 0, "قفل پس از خطا آزاد نشد");
  assert.strictEqual(A.isBusy(), false);
  assert.deepStrictEqual(fs.readdirSync(dir), [], "فایل موقت باقی ماند");
  srv.streamError = false;
  assert.ok((await A.createBackup("manual")).name, "پشتیبان بعدی باید ممکن باشد");
});

exports["بند ۴۷/پشتیبان: اگر آزادسازی قفل شکست بخورد اتصال destroy می‌شود (قفل روی اتصال بیکار استخر نمی‌ماند)"] = async () => withBackupDir(async () => {
  const { srv, pool } = makeServer();
  const A = H.load("backup.js")(pool());
  srv.failRelease = true;
  await A.createBackup("manual");
  const conn = srv.conns[srv.conns.length - 1];
  assert.ok(conn.destroyed, "اتصال باید بسته شود");
  assert.strictEqual(conn.released, 0, "اتصال دارای قفل نباید به استخر برگردد");
  assert.strictEqual(srv.locks.size, 0);
});

const lockFailureOf = (e) => e.name === "UserError" && e.status === 503 && e.error === "lock_unavailable" && e.expose === true && !/secret-host|ER_/.test(e.message);

exports["بند ۴۷/پشتیبان (fail-closed): اگر قفل گرفته نشود (خطا/NULL/نامفهوم/ردیف خالی) پشتیبان شروع نمی‌شود؛ ۵۰۳، بدون فایل، بدون تراکنش، اتصال بسته"] = async () => withBackupDir(async (dir) => {
  await captureErrors(async () => {
    for (const mode of ["throw", "null", "garbage", "empty"]) {
      const { srv, pool } = makeServer();
      const A = H.load("backup.js")(pool());
      const filesBefore = fs.readdirSync(dir);
      srv.lockMode = mode;
      await assert.rejects(A.createBackup("manual"), lockFailureOf, mode);
      assert.deepStrictEqual(fs.readdirSync(dir), filesBefore, `${mode}: نباید هیچ فایلی (حتی .tmp) ساخته شود`);
      assert.ok(!srv.log.some((l) => /START TRANSACTION|SELECT \* FROM/.test(l)), `${mode}: نباید به خواندن داده برسد`);
      const conn = srv.conns[srv.conns.length - 1];
      assert.ok(conn.destroyed && conn.released === 0, `${mode}: اتصال نامطمئن باید بسته شود نه به استخر برگردد`);
      assert.strictEqual(srv.locks.size, 0, `${mode}: قفلی نباید بماند`);
      assert.strictEqual(A.isBusy(), false, `${mode}: busy باید بازنشانی شود`);
      srv.lockMode = "ok";
      assert.ok((await A.createBackup("manual")).name, `${mode}: پس از رفع خطا باید کار کند`);
    }
  });
});

exports["بند ۴۷/پشتیبان (fail-closed): مهلت پرسش قفل (پاسخ نمی‌رسد) هم ادامه بدون قفل نیست؛ GET_LOCK معلق ← ۵۰۳ پس از مهلت"] = async () => withBackupDir(async (dir) => {
  const { srv, pool } = makeServer();
  const dbLock = H.load("dbLock.js");
  const conn = (await pool().getConnection());
  srv.lockMode = "hang";
  await captureErrors(async () => {
    await assert.rejects(dbLock.acquireOrThrow(conn, "backup", { timeoutMs: 30 }), lockFailureOf);
    await dbLock.finish(conn, "backup");
  });
  assert.ok(conn.destroyed && conn.released === 0, "اتصالِ دارای پاسخ گم‌شده باید بسته شود");
  assert.deepStrictEqual(fs.readdirSync(dir), []);
});

exports["بند ۴۷/پشتیبان (fail-closed): MySQL قفل را داده ولی پاسخ نرسیده ← عملیات رد می‌شود و قفل با بسته‌شدن اتصال آزاد می‌شود (فرایند دیگر معطل نمی‌ماند)"] = async () => withBackupDir(async (dir) => {
  const { srv, pool } = makeServer();
  const A = H.load("backup.js")(pool()), B = H.load("backup.js")(pool());
  srv.lockMode = "grantThenThrow";
  await captureErrors(async () => { await assert.rejects(A.createBackup("manual"), lockFailureOf); });
  assert.strictEqual(srv.locks.size, 0, "قفلی که سمت MySQL گرفته شده بود باید با destroy آزاد شود");
  assert.deepStrictEqual(fs.readdirSync(dir), []);
  srv.lockMode = "ok";
  assert.ok((await B.createBackup("manual")).name, "فرایند B نباید پشت قفل گمشده بماند");
});

// ---------------------------------------------------------------------------- v123_1b: اتصال نامطمئن پیش از هر پرسش صف‌شده destroy می‌شود
// اتصال ساختگیِ «صف‌دار» مثل mysql2: پرسش‌ها پشت هم اجرا می‌شوند؛ GET_LOCK هرگز تمام نمی‌شود، پس هر پرسش بعدی (ROLLBACK، SET ...) هم هرگز تمام نمی‌شود.
function hangingConn() {
  const c = { events: [], afterDestroy: [], released: 0, destroyed: 0 };
  c.query = (sql) => { sql = String(sql).replace(/\s+/g, " ").trim(); c.events.push("query:" + sql); if (c.destroyed) c.afterDestroy.push(sql); return never(); };
  c.rollback = () => c.query("ROLLBACK"); c.beginTransaction = () => c.query("BEGIN"); c.commit = () => c.query("COMMIT");
  c.release = () => { c.events.push("release"); c.released++; };
  c.destroy = () => { c.events.push("destroy"); c.destroyed++; };
  c.connection = { query: () => { throw new Error("نباید به استریم برسد"); } };
  return c;
}
// مهلت‌های ≥۵ ثانیه (مهلت پیش‌فرض GET_LOCK و پاک‌سازی) را برای تست کوتاه می‌کند؛ مهلت‌های دیگر دست‌نخورده‌اند
async function withFastLockTimers(fn) {
  const orig = global.setTimeout;
  global.setTimeout = (f, ms, ...a) => orig(f, ms >= 5000 ? 20 : ms, ...a);
  try { return await fn(); } finally { global.setTimeout = orig; }
}
const onlyGetLockThenDestroy = (c, label) => {
  assert.strictEqual(c.events.length, 2, `${label}: فقط GET_LOCK و سپس destroy؛ دیده شد: ${c.events.join(" | ")}`);
  assert.ok(/^query:SELECT GET_LOCK/.test(c.events[0]), label);
  assert.strictEqual(c.events[1], "destroy", `${label}: destroy باید پیش از هر پرسش دیگر باشد`);
  assert.deepStrictEqual([c.released, c.destroyed, c.afterDestroy.length], [0, 1, 0], `${label}: نه release، نه destroy دوباره، نه پرسش پس از destroy`);
};
// استخری که بار اول اتصال معلق می‌دهد و پس از آن اتصال سالم (برای اثبات اینکه busy و وضعیت درونی پاک شده‌اند)
function poolHangThenGood() {
  const { srv, pool } = makeServer(); const good = pool(); const hang = hangingConn(); let n = 0;
  return { srv, hang, pool: { query: good.query, async getConnection() { return n++ === 0 ? hang : good.getConnection(); } } };
}

exports["v123_1b/dbLock: GET_LOCK بی‌پاسخ ← اتصال همان لحظه destroy می‌شود؛ cleanup رویش پرسشی نمی‌فرستد؛ finish (حتی دوبار) release/destroy دوباره نمی‌کند"] = async () => {
  const { tryAcquire, acquireOrThrow, cleanup, finish, isUsable } = H.load("dbLock.js");
  await captureErrors(async () => {
    const c = hangingConn();
    assert.strictEqual(await within(tryAcquire(c, "backup", 0, { timeoutMs: 30 }), "tryAcquire"), "unavailable");
    onlyGetLockThenDestroy(c, "tryAcquire");
    assert.strictEqual(isUsable(c), false);
    let ran = false;
    assert.strictEqual(await within(cleanup(c, () => { ran = true; return c.query("ROLLBACK"); }), "cleanup"), false);
    assert.strictEqual(ran, false, "cleanup نباید روی اتصال destroy‌شده تابع را اجرا کند");
    await within(finish(c, "backup"), "finish#1"); await within(finish(c, "backup"), "finish#2");
    onlyGetLockThenDestroy(c, "پس از cleanup و دو finish");

    const d = hangingConn();
    await assert.rejects(within(acquireOrThrow(d, "backup", { timeoutMs: 30 }), "acquireOrThrow"), (e) => e.status === 503 && e.error === "lock_unavailable");
    onlyGetLockThenDestroy(d, "acquireOrThrow");
    await within(finish(d, "backup"), "finish"); onlyGetLockThenDestroy(d, "acquireOrThrow + finish");
  });
  // اتصالِ بدون destroy: به‌جای آن دقیقاً یک‌بار release می‌شود و finish دوباره release نمی‌کند
  await captureErrors(async () => {
    const e = { released: 0, query: () => never(), release() { this.released++; } };
    assert.strictEqual(await tryAcquire(e, "backup", 0, { timeoutMs: 30 }), "unavailable");
    await finish(e, "backup"); await finish(e, "backup");
    assert.strictEqual(e.released, 1);
  });
};

exports["v123_1b/dbLock.release/finish: فقط نتیجهٔ RELEASE_LOCK = ۱ (۱، 1n، \"1\"، ردیف آرایه‌ای یا هر نام ستون) موفق است؛ ۰، NULL، ردیف خالی، نتیجهٔ نامنتظره ← destroy نه release"] = async () => {
  const { tryAcquire, release, finish } = H.load("dbLock.js");
  const mk = (relRes) => fakeConn((sql) => (/RELEASE_LOCK/.test(sql) ? relRes() : [[{ ok: 1 }]]));
  for (const [label, res] of [["1", () => [[{ r: 1 }]]], ["'1'", () => [[{ "RELEASE_LOCK('payslip:backup')": "1" }]]], ["1n", () => [[{ x: 1n }]]], ["ردیف آرایه‌ای", () => [[[1]]]]]) {
    const c = mk(res); await tryAcquire(c, "backup");
    assert.strictEqual(await release(c, "backup"), true, label);
    await finish(c, "backup");
    assert.deepStrictEqual([c.calls.released, c.calls.destroyed], [1, 0], `${label}: موفق ← release به استخر`);
  }
  const bad = [["0", () => [[{ r: 0 }]]], ["'0'", () => [[{ r: "0" }]]], ["0n", () => [[{ r: 0n }]]], ["NULL", () => [[{ r: null }]]], ["undefined", () => [[{ r: undefined }]]],
    ["۲", () => [[{ r: 2 }]]], ["-1", () => [[{ r: -1 }]]], ["'yes'", () => [[{ r: "yes" }]]], ["true", () => [[{ r: true }]]], ["ردیف خالی", () => [[]]], ["rows تهی", () => [null]],
    ["بدون rows", () => []], ["ردیف تهی", () => [[null]]], ["ردیف بدون ستون", () => [[{}]]], ["ردیف آرایه‌ای ۰", () => [[[0]]]], ["ردیف آرایه‌ای خالی", () => [[[]]]]];
  for (const [label, res] of bad) {
    const c = mk(res); await tryAcquire(c, "backup");
    assert.strictEqual(await release(c, "backup"), false, label);
    const d = mk(res); await tryAcquire(d, "backup");
    await finish(d, "backup");
    assert.deepStrictEqual([d.calls.released, d.calls.destroyed], [0, 1], `${label}: نتیجهٔ غیر از ۱ ← destroy نه برگشت به استخر`);
    await finish(d, "backup");
    assert.deepStrictEqual([d.calls.released, d.calls.destroyed], [0, 1], `${label}: finish دوباره نه release می‌کند نه destroy`);
  }
};

exports["v123_1b/پشتیبان: RELEASE_LOCK نتیجهٔ ۰ یا NULL بدهد ← اتصال destroy می‌شود نه release (createBackup و restoreFromFile)"] = async () => withBackupDir(async () => {
  for (const mode of ["zero", "null", "empty"]) {
    const { srv, pool } = makeServer(); const pl = pool(); const orig = pl.getConnection;
    pl.getConnection = async () => { const c = await orig(); const q = c.query; c.query = async (s, p) => { if (/^SELECT RELEASE_LOCK/.test(String(s))) { await q(s, p); return mode === "zero" ? [[{ r: 0 }]] : mode === "null" ? [[{ r: null }]] : [[]]; } return q(s, p); }; return c; };
    const A = H.load("backup.js")(pl);
    const info = await A.createBackup("manual");
    assert.ok(info.name, mode);
    let conn = srv.conns[srv.conns.length - 1];
    assert.ok(conn.destroyed && conn.released === 0, `${mode}: createBackup اتصال باید destroy شود`);
    await A.restoreFromFile(info.name, { safety: false });
    conn = srv.conns[srv.conns.length - 1];
    assert.ok(conn.destroyed && conn.released === 0, `${mode}: restoreFromFile اتصال باید destroy شود`);
    assert.strictEqual(A.isBusy(), false);
  }
});

exports["v123_1b/dbLock.cleanup: مرحلهٔ پاک‌سازیِ معلق روی اتصال سالم با مهلت رد و اتصال destroy می‌شود؛ خطای عادی اتصال را نمی‌بندد"] = async () => {
  const { tryAcquire, cleanup, finish } = H.load("dbLock.js");
  const c = fakeConn((sql) => (/ROLLBACK/.test(sql) ? never() : [[{ ok: 1 }]]));
  assert.strictEqual(await tryAcquire(c, "backup"), "acquired");
  assert.strictEqual(await within(cleanup(c, () => c.query("ROLLBACK"), 30), "cleanup"), false);
  assert.deepStrictEqual([c.calls.destroyed, c.calls.released], [1, 0]);
  await finish(c, "backup");
  assert.deepStrictEqual([c.calls.destroyed, c.calls.released, c.calls.queries.map((q) => q[0]).filter((x) => /RELEASE_LOCK/.test(x)).length], [1, 0, 0], "پس از destroy نه release و نه RELEASE_LOCK");

  const ok = fakeConn(() => [[{ ok: 1 }]]);
  await tryAcquire(ok, "backup");
  assert.strictEqual(await cleanup(ok, () => { throw new Error("ER_X"); }), false);
  assert.strictEqual(ok.calls.destroyed, 0, "خطای عادی پاک‌سازی اتصال را نمی‌بندد");
  await finish(ok, "backup");
  assert.deepStrictEqual([ok.calls.released, ok.calls.destroyed], [1, 0]);
};

exports["v123_1b/پشتیبان: GET_LOCK بی‌پاسخ و پرسش‌های بعدی در صف ← ROLLBACK هرگز فرستاده نمی‌شود؛ اتصال پیش از هر چیز destroy می‌شود؛ ۵۰۳ بدون معطلی؛ busy بازنشانی می‌شود"] = async () => withBackupDir(async (dir) => withFastLockTimers(async () => {
  const { srv, hang, pool } = poolHangThenGood();
  const A = H.load("backup.js")(pool);
  await captureErrors(async () => { await assert.rejects(within(A.createBackup("manual"), "createBackup (نباید در ROLLBACK معلق بماند)", 3000), lockFailureOf); });
  onlyGetLockThenDestroy(hang, "createBackup");
  assert.strictEqual(A.isBusy(), false, "busy باید بازنشانی شود");
  assert.deepStrictEqual(fs.readdirSync(dir), [], "هیچ فایلی ساخته نشود");
  assert.ok((await within(A.createBackup("manual"), "createBackup دوم")).name, "پس از آن با اتصال سالم باید کار کند");
  assert.strictEqual(srv.locks.size, 0);
}));

exports["v123_1b/بازیابی: GET_LOCK بی‌پاسخ ← نه rollback، نه SET FOREIGN_KEY_CHECKS، نه DELETE؛ اتصال destroy؛ دیتابیس دست‌نخورده؛ busy بازنشانی (با و بدون پشتیبان ایمنی)"] = async () => withBackupDir(async () => {
  const seedSrv = makeServer(); const seed = await H.load("backup.js")(seedSrv.pool()).createBackup("manual");
  for (const safety of [false, true]) {
    await withFastLockTimers(async () => {
      const { srv, hang, pool } = poolHangThenGood();
      const B = H.load("backup.js")(pool);
      const before = JSON.stringify(srv.tables);
      await captureErrors(async () => { await assert.rejects(within(B.restoreFromFile(seed.name, { safety }), `restoreFromFile safety=${safety}`, 3000), lockFailureOf); });
      onlyGetLockThenDestroy(hang, `restore safety=${safety}`);
      assert.strictEqual(JSON.stringify(srv.tables), before, "دیتابیس نباید تغییر کند");
      assert.ok(!srv.log.some((l) => /DELETE FROM|INSERT INTO|FOREIGN_KEY_CHECKS/.test(l)));
      assert.strictEqual(B.isBusy(), false);
      assert.ok((await within(B.restoreFromFile(seed.name, { safety: false }), "restore دوم")).tables, "پس از آن با اتصال سالم باید کار کند");
    });
  }
});

exports["v123_1b/پشتیبان: ROLLBACK پاک‌سازی روی اتصال دارای قفل معلق بماند ← با مهلت destroy می‌شود (قفل آزاد، نه release به استخر، busy بازنشانی)"] = async () => withBackupDir(async () => withFastLockTimers(async () => {
  const { srv, pool } = makeServer(); const pl = pool(); const orig = pl.getConnection;
  pl.getConnection = async () => { const c = await orig(); const q = c.query; c.query = (s, p) => (/^ROLLBACK/.test(String(s)) ? never() : q(s, p)); return c; };
  const A = H.load("backup.js")(pl);
  assert.ok((await within(A.createBackup("manual"), "createBackup با ROLLBACK معلق", 3000)).name, "خودِ پشتیبان کامل شده است");
  const conn = srv.conns[srv.conns.length - 1];
  assert.ok(conn.destroyed && conn.released === 0, "اتصال باید destroy شود نه release");
  assert.strictEqual(srv.locks.size, 0, "با destroy قفل آزاد می‌شود");
  assert.strictEqual(A.isBusy(), false);
}));

exports["بند ۴۷/بازیابی (fail-closed): اگر قفل گرفته نشود هیچ DELETE/INSERT/FOREIGN_KEY_CHECKS=0 اجرا نمی‌شود و دیتابیس دست‌نخورده می‌ماند"] = async () => withBackupDir(async () => {
  const { srv, pool } = makeServer();
  const A = H.load("backup.js")(pool());
  const seed = await A.createBackup("manual");
  await captureErrors(async () => {
    for (const mode of ["throw", "null", "garbage", "empty", "grantThenThrow"]) {
      srv.tables.people = [{ id: 9, code: "z" }];
      const before = JSON.stringify(srv.tables), logLen = srv.log.length;
      srv.lockMode = mode;
      await assert.rejects(A.restoreFromFile(seed.name, { safety: false }), lockFailureOf, mode);
      assert.strictEqual(JSON.stringify(srv.tables), before, `${mode}: دیتابیس نباید تغییر کند`);
      const ran = srv.log.slice(logLen);
      assert.ok(!ran.some((l) => /DELETE FROM|INSERT INTO|FOREIGN_KEY_CHECKS = 0|BEGIN|START TRANSACTION/.test(l)), `${mode}: دستور تغییردهنده اجرا شد: ${ran.join(" | ")}`);
      const conn = srv.conns[srv.conns.length - 1];
      assert.ok(conn.destroyed && conn.released === 0, `${mode}: اتصال باید بسته شود`);
      assert.strictEqual(srv.locks.size, 0, `${mode}: قفلی نباید بماند`);
      assert.strictEqual(A.isBusy(), false);
    }
    // با پشتیبان ایمنی (پیش‌فرض) هم رد می‌شود: خودِ پشتیبان ایمنی قفل نمی‌گیرد ← بازیابی شروع نمی‌شود
    srv.lockMode = "throw"; srv.tables.people = [{ id: 9, code: "z" }];
    const logLen = srv.log.length;
    await assert.rejects(A.restoreFromFile(seed.name), lockFailureOf);
    assert.ok(!srv.log.slice(logLen).some((l) => /DELETE FROM|INSERT INTO/.test(l)));
    assert.deepStrictEqual(srv.tables.people, [{ id: 9, code: "z" }]);
  });
  srv.lockMode = "ok";
  assert.ok((await A.restoreFromFile(seed.name, { safety: false })).tables, "پس از رفع خطا باید کار کند");
});

exports["بند ۴۷/بازیابی: خطا پس از گرفتن قفل (درج ناموفق) قفل را در finally آزاد می‌کند و busy را بازنشانی می‌کند؛ اتصال سالم به استخر برمی‌گردد"] = async () => withBackupDir(async () => {
  const { srv, pool } = makeServer();
  const A = H.load("backup.js")(pool());
  const seed = await A.createBackup("manual");
  srv.failInsertOn = "people";
  await captureErrors(async () => { await assert.rejects(A.restoreFromFile(seed.name, { safety: false })); });
  assert.strictEqual(srv.locks.size, 0, "قفل پس از شکست بازیابی آزاد نشد");
  assert.strictEqual(A.isBusy(), false);
  const conn = srv.conns[srv.conns.length - 1];
  assert.ok(conn.released === 1 && !conn.destroyed, "اتصال سالم باید release شود");
  assert.ok(srv.log.some((l) => new RegExp(`#${conn.id} SELECT RELEASE_LOCK`).test(l)), "باید RELEASE_LOCK صریح زده شود");
  srv.failInsertOn = null;
  assert.ok((await A.restoreFromFile(seed.name, { safety: false })).tables, "بازیابی بعدی باید ممکن باشد");
});

exports["بند ۴۷/مسیر HTTP پشتیبان: قفلِ فرایند دیگر ← ۴۰۹ busy؛ قفل ناموفق ← ۵۰۳ lock_unavailable با پیام عمومی؛ عادی ← ۲۰۰"] = async () => withBackupDir(async () => {
  const { srv, pool } = makeServer();
  H.setPool(pool());
  const before = H.routers.length; H.load("routes/backup.js"); const R = H.routers.slice(before)[0];
  const create = R.handlers["POST /create"], restore = R.handlers["POST /restore/:name"];
  assert.ok(create && restore, "هندلرها پیدا نشد");
  const ok = await H.run(create, {});
  assert.strictEqual(ok.status, 200); assert.strictEqual(ok.body.ok, true);

  srv.locks.set(lockOf("backup"), 9999);
  const busy = await H.run(create, {});
  assert.strictEqual(busy.status, 409); assert.strictEqual(busy.body.error, "busy");
  srv.locks.clear();

  await captureErrors(async () => {
    srv.lockMode = "throw";
    for (const [h, req] of [[create, {}], [restore, { params: { name: ok.body.file.name }, body: { confirm: true } }]]) {
      const r = await H.run(h, req);
      assert.strictEqual(r.status, 503, JSON.stringify(r.body));
      assert.strictEqual(r.body.error, "lock_unavailable");
      assert.ok(!/secret-host|ER_/.test(JSON.stringify(r.body)), "جزئیات داخلی نباید به کاربر برسد");
    }
  });
});

exports["بند ۴۷/پشتیبان خودکار: قفلِ فرایند دیگر پیام عادی است نه شکست؛ خطای واقعی هنوز هشدار می‌دهد"] = async () => withBackupDir(async () => {
  const { srv, pool } = makeServer();
  const p = pool();
  const A = H.load("backup.js")(p);
  const timers = [], origT = global.setTimeout, origI = global.setInterval;
  const fake = (fn) => { timers.push(fn); return { unref() {} }; };
  const prevAuto = process.env.BACKUP_AUTO; delete process.env.BACKUP_AUTO;
  global.setTimeout = fake; global.setInterval = fake;
  let ctl;
  const msgs = { log: [], warn: [] };
  try { ctl = A.startAuto({ log: (...a) => msgs.log.push(a.join(" ")), warn: (...a) => msgs.warn.push(a.join(" ")) }); }
  finally { global.setTimeout = origT; global.setInterval = origI; if (prevAuto !== undefined) process.env.BACKUP_AUTO = prevAuto; }
  assert.ok(ctl && timers.length === 2, "startAuto باید دو زمان‌سنج بگذارد");
  srv.locks.set(lockOf("backup"), 9999);            // فرایند دیگری قفل را دارد
  await timers[0]();
  assert.strictEqual(msgs.warn.length, 0, "نباید هشدار شکست بدهد: " + msgs.warn.join("|"));
  assert.ok(msgs.log.some((m) => /رد شد/.test(m)), "باید پیام عادی بدهد: " + msgs.log.join("|"));
  srv.locks.clear();
  const brokenPool = { async getConnection() { throw new Error("ER_CON_COUNT_ERROR"); }, query: p.query };
  const B = H.load("backup.js")(brokenPool);
  global.setTimeout = fake; global.setInterval = fake; timers.length = 0;
  try { B.startAuto({ log: (...a) => msgs.log.push(a.join(" ")), warn: (...a) => msgs.warn.push(a.join(" ")) }); }
  finally { global.setTimeout = origT; global.setInterval = origI; }
  await timers[0]();
  assert.ok(msgs.warn.some((m) => /ناموفق بود/.test(m)), "خطای واقعی باید هشدار بدهد");
  // قفل گرفته نشد (خطای قفل، نه busy بودن) ← شکست واقعی است: هشدار، نه پیام عادی «رد شد»
  const C = H.load("backup.js")(p);
  srv.lockMode = "throw";
  msgs.log.length = 0; msgs.warn.length = 0; timers.length = 0;
  global.setTimeout = fake; global.setInterval = fake;
  try { C.startAuto({ log: (...a) => msgs.log.push(a.join(" ")), warn: (...a) => msgs.warn.push(a.join(" ")) }).stop(); }
  finally { global.setTimeout = origT; global.setInterval = origI; }
  await captureErrors(async () => { await timers[0](); });
  assert.ok(msgs.warn.some((m) => /ناموفق بود/.test(m)), "خطای قفل باید هشدار بدهد: " + msgs.warn.join("|"));
  assert.ok(!msgs.log.some((m) => /رد شد/.test(m)), "خطای قفل نباید مثل busy عادی گزارش شود");
  assert.ok(!fs.readdirSync(process.env.BACKUP_DIR).some((f) => f.endsWith(".tmp")), "فایل موقتی نباید بماند");
  ctl.stop();
});

// ---------------------------------------------------------------------------- بارگذاری بیمه بین دو فرایند
function insuranceDb() {
  const st = { members: [], files: {}, log: [] };
  const q = async (sql, p) => {
    sql = String(sql).replace(/\s+/g, " ").trim(); st.log.push(sql);
    if (/^SELECT batch FROM insurance_files WHERE id = 1( FOR UPDATE)?$/.test(sql)) return [st.files[1] ? [{ batch: st.files[1].batch }] : []];
    if (sql === "SELECT DISTINCT batch FROM insurance_members") return [[...new Set(st.members.map((r) => r.batch))].map((batch) => ({ batch }))];
    if (sql === "DELETE FROM insurance_members WHERE batch IN (?)") { const dead = new Set(p[0]); st.members = st.members.filter((r) => !dead.has(r.batch)); return [{}]; }
    if (sql === "DELETE FROM insurance_members WHERE batch = ?") { st.members = st.members.filter((r) => r.batch !== p[0]); return [{}]; }
    if (/^INSERT INTO insurance_members/.test(sql)) { for (const r of p[0]) st.members.push({ batch: r[0], main_id: r[1], rel: r[7], cancelled: r[18] }); return [{}]; }
    if (/^SELECT COUNT\(\*\) AS n, SUM\(rel = .*\) AS heads, SUM\(cancelled\) AS canc FROM insurance_members WHERE batch = \?$/.test(sql)) {
      const rs = st.members.filter((r) => r.batch === p[0]);
      return [[{ n: rs.length, heads: rs.filter((r) => r.rel === "سرپرست").length, canc: rs.filter((r) => r.cancelled).length }]];
    }
    if (/^REPLACE INTO insurance_files/.test(sql)) { st.files[1] = { batch: p[0], row_count: p[3] }; return [{}]; }
    throw new Error("unhandled sql: " + sql);
  };
  const conn = { query: q, async beginTransaction() { st.log.push("BEGIN"); }, async commit() { st.log.push("COMMIT"); }, async rollback() { st.log.push("ROLLBACK"); }, release() {} };
  return { st, pool: { query: q, async getConnection() { return conn; } } };
}
const loadInsurance = () => { const before = H.routers.length; const mod = H.load("routes/insurance.js"); return { mod, R: H.routers.slice(before)[0] }; };
const tokenAt = (msAgo) => Math.floor((Date.now() - msAgo) / 1000).toString(16).padStart(8, "0") + "0123456789abcdef";
const rowsOf = (n, tag) => Array.from({ length: n }, (_, i) => ({ mainid: `${tag}${i}`, pcode: `${tag}${i}`, nid: `${1000000000 + i}`, fname: "x", lname: "y", rel: "سرپرست" }));

exports["بند ۴۷/بیمه: شناسهٔ بارگذاری ۲۴ هگز با زمان ساخت داخلش؛ سن و یتیم‌بودن درست محاسبه می‌شود"] = async () => {
  const { mod } = loadInsurance();
  const { newBatchToken, batchAgeMs, isOrphanBatch, ORPHAN_MIN_AGE_MS } = mod.batchToken;
  assert.strictEqual(ORPHAN_MIN_AGE_MS, 6 * 3600e3);
  const seen = new Set(); const t0 = Date.now();
  for (let i = 0; i < 500; i++) { const t = newBatchToken(); assert.ok(/^[0-9a-f]{24}$/.test(t), t); seen.add(t); }
  assert.strictEqual(seen.size, 500, "شناسه‌ها یکتا نیستند");
  const t = newBatchToken(1700000000000);
  assert.strictEqual(parseInt(t.slice(0, 8), 16), 1700000000, "۸ نویسهٔ اول = ثانیهٔ یونیکس");
  assert.ok(Math.abs(batchAgeMs(newBatchToken(), t0)) < 5000, "شناسهٔ تازه سنش نزدیک صفر است");
  assert.strictEqual(batchAgeMs(tokenAt(7 * 3600e3)) >= 7 * 3600e3 - 2000, true);
  assert.strictEqual(batchAgeMs("ffffffff" + "0".repeat(16)), Infinity, "زمان آینده (شناسهٔ قدیمی ۹۶ بیت تصادفی) ← کهنه");
  assert.strictEqual(batchAgeMs("zzzzzzzz" + "0".repeat(16)), Infinity, "غیرهگز ← کهنه");
  const keep = new Set(["kept"]);
  assert.strictEqual(isOrphanBatch(tokenAt(5 * 60e3), keep), false, "۵ دقیقه ← زنده");
  assert.strictEqual(isOrphanBatch(tokenAt(5 * 3600e3), keep), false, "۵ ساعت ← هنوز زنده");
  assert.strictEqual(isOrphanBatch(tokenAt(7 * 3600e3), keep), true, "۷ ساعت ← یتیم");
  const old = tokenAt(48 * 3600e3);
  assert.strictEqual(isOrphanBatch(old, new Set([old])), false, "batch محافظت‌شده هرگز یتیم نیست");
};

exports["بند ۴۷/بیمه: شروع بارگذاری فقط batchهای کهنهٔ غیرفعال را پاک می‌کند؛ بارگذاری تازهٔ فرایند دیگر و فایل فعلی سالم می‌مانند"] = async () => {
  const { st, pool } = insuranceDb(); H.setPool(pool);
  const cur = tokenAt(30 * 24 * 3600e3), otherProc = tokenAt(5 * 60e3), old = tokenAt(7 * 3600e3), legacy = "ffffffff" + "a".repeat(16), ancient = "00000001" + "b".repeat(16);
  st.files[1] = { batch: cur };
  for (const b of [cur, otherProc, old, legacy, ancient]) st.members.push({ batch: b, rel: "سرپرست" });
  const { R } = loadInsurance();
  const r = await H.run(R.handlers["POST /upload/begin"], { user: { id: 1 }, tokenHash: "s1" });
  assert.ok(/^[a-f0-9]{24}$/.test(r.body.token));
  assert.deepStrictEqual([...new Set(st.members.map((m) => m.batch))].sort(), [cur, otherProc].sort(), "فقط فایل فعلی و بارگذاری تازهٔ فرایند دیگر می‌ماند");
  assert.ok(!st.log.some((l) => /batch NOT IN|batch <> /.test(l)), "الگوی قدیمی «هر چه در حافظهٔ من نیست» نباید باقی بماند");
};

exports["بند ۴۷/بیمه (رگرسیون خرابی داده): بارگذاری فرایند A با شروع و پایان بارگذاری فرایند B ناقص نمی‌شود"] = async () => {
  const { st, pool } = insuranceDb(); H.setPool(pool);
  const A = loadInsurance().R, B = loadInsurance().R;      // دو فرایند: دو حافظهٔ جدا، یک دیتابیس
  const run = (R, key, user, sess, body) => H.run(R.handlers[key], { user: { id: user }, tokenHash: sess, body });

  const tokA = (await run(A, "POST /upload/begin", 1, "sA")).body.token;
  assert.strictEqual((await run(A, "POST /upload", 1, "sA", { token: tokA, rows: rowsOf(3, "a") })).body.ok, true);
  assert.strictEqual(st.members.filter((m) => m.batch === tokA).length, 3);

  // فرایند B یک بارگذاری کامل را همین حالا شروع و تمام می‌کند
  const tokB = (await run(B, "POST /upload/begin", 2, "sB")).body.token;
  assert.strictEqual(st.members.filter((m) => m.batch === tokA).length, 3, "شروع B ردیف‌های در جریان A را پاک کرد");
  const doneB = await run(B, "POST /upload", 2, "sB", { token: tokB, last: true, fileName: "b.xlsx", rows: rowsOf(4, "b") });
  assert.strictEqual(doneB.body.ok, true, JSON.stringify(doneB.body));
  assert.strictEqual(st.files[1].batch, tokB);
  assert.strictEqual(st.members.filter((m) => m.batch === tokA).length, 3, "پایان B ردیف‌های در جریان A را پاک کرد");

  // A ادامه می‌دهد و تمام می‌کند: فایل ثبت‌شده باید هر ۵ ردیف را داشته باشد (نه فقط ردیف‌های تکهٔ آخر)
  const doneA = await run(A, "POST /upload", 1, "sA", { token: tokA, last: true, fileName: "a.xlsx", rows: rowsOf(2, "a2") });
  assert.strictEqual(doneA.body.ok, true, JSON.stringify(doneA.body));
  assert.strictEqual(doneA.body.rows, 5, "فایل ناقص ثبت شد");
  assert.strictEqual(st.files[1].batch, tokA);
  assert.strictEqual(st.files[1].row_count, 5);
  assert.strictEqual(st.members.filter((m) => m.batch === tokA).length, 5);
  assert.strictEqual(st.members.filter((m) => m.batch === tokB).length, 0, "فایل فعلیِ قبلی (B) باید پاک شود");
  assert.deepStrictEqual([...new Set(st.members.map((m) => m.batch))], [tokA]);
};

exports["بند ۴۷/بیمه: پایان بارگذاری ردیف فایل فعلی را قفل می‌کند (FOR UPDATE) و فقط فایل قبلی و یتیم‌های کهنه را پاک می‌کند"] = async () => {
  const { st, pool } = insuranceDb(); H.setPool(pool);
  const prev = tokenAt(2 * 24 * 3600e3), otherProc = tokenAt(60e3), old = tokenAt(9 * 3600e3);
  st.files[1] = { batch: prev };
  for (const b of [prev, otherProc, old]) st.members.push({ batch: b, rel: "سرپرست" });
  const { R } = loadInsurance();
  const tok = (await H.run(R.handlers["POST /upload/begin"], { user: { id: 1 }, tokenHash: "s" })).body.token;
  assert.ok(!st.members.some((m) => m.batch === old), "یتیم کهنه در begin پاک می‌شود");
  st.members.push({ batch: old, rel: "سرپرست" });          // دوباره بگذار تا پاک‌سازی مرحلهٔ پایانی هم دیده شود
  st.log.length = 0;
  const done = await H.run(R.handlers["POST /upload"], { user: { id: 1 }, tokenHash: "s", body: { token: tok, last: true, fileName: "f.xlsx", rows: rowsOf(2, "n") } });
  assert.strictEqual(done.body.ok, true, JSON.stringify(done.body));
  const idx = (re) => st.log.findIndex((l) => re.test(l));
  const [iBegin, iLock, iReplace, iDelPrev, iDelOrph, iCommit] = [idx(/^BEGIN$/), idx(/FOR UPDATE$/), idx(/^REPLACE INTO insurance_files/), idx(/^DELETE FROM insurance_members WHERE batch = \?$/), idx(/^DELETE FROM insurance_members WHERE batch IN/), idx(/^COMMIT$/)];
  assert.ok(iBegin >= 0 && iBegin < iLock && iLock < iReplace && iReplace < iDelPrev && iDelPrev < iDelOrph && iDelOrph < iCommit, "ترتیب دستورها در تراکنش نادرست است: " + JSON.stringify([iBegin, iLock, iReplace, iDelPrev, iDelOrph, iCommit]));
  assert.deepStrictEqual([...new Set(st.members.map((m) => m.batch))].sort(), [otherProc, tok].sort(), "بارگذاری تازهٔ فرایند دیگر باید بماند");
};

exports["بند ۴۷/بیمه: بارگذاریِ فعالِ همین فرایند حتی با شناسهٔ بسیار قدیمی توسط begin/پایانِ کاربر دیگر پاک نمی‌شود"] = async () => {
  const { st, pool } = insuranceDb(); H.setPool(pool);
  const { R } = loadInsurance();
  const realNow = Date.now;
  let tokOld;
  try { Date.now = () => realNow() - 8 * 3600e3; tokOld = (await H.run(R.handlers["POST /upload/begin"], { user: { id: 1 }, tokenHash: "s1" })).body.token; }
  finally { Date.now = realNow; }
  assert.ok(Date.now() - parseInt(tokOld.slice(0, 8), 16) * 1000 >= 8 * 3600e3 - 2000, "شناسه باید ۸ ساعت قدیمی باشد");
  const chunk = await H.run(R.handlers["POST /upload"], { user: { id: 1 }, tokenHash: "s1", body: { token: tokOld, rows: rowsOf(3, "o") } });
  assert.strictEqual(chunk.body.ok, true, JSON.stringify(chunk.body));          // اکنون در این فرایند «فعال» است (last = اکنون)
  const tokNew = (await H.run(R.handlers["POST /upload/begin"], { user: { id: 2 }, tokenHash: "s2" })).body.token;
  assert.strictEqual(st.members.filter((m) => m.batch === tokOld).length, 3, "begin کاربر دیگر بارگذاری فعالِ قدیمی را پاک کرد");
  const done = await H.run(R.handlers["POST /upload"], { user: { id: 2 }, tokenHash: "s2", body: { token: tokNew, last: true, fileName: "n.xlsx", rows: rowsOf(2, "n") } });
  assert.strictEqual(done.body.ok, true, JSON.stringify(done.body));
  assert.strictEqual(st.members.filter((m) => m.batch === tokOld).length, 3, "پایان کاربر دیگر بارگذاری فعالِ قدیمی را پاک کرد");
};

exports["بند ۴۷/بیمه: مسیر خطا همچنان فقط batch خودش را پاک می‌کند و توکن را باطل می‌کند"] = async () => {
  const { st, pool } = insuranceDb(); H.setPool(pool);
  const other = tokenAt(60e3); st.members.push({ batch: other, rel: "سرپرست" });
  const { R } = loadInsurance();
  const tok = (await H.run(R.handlers["POST /upload/begin"], { user: { id: 1 }, tokenHash: "s" })).body.token;
  const origQuery = pool.query; let boom = true;
  const conn = await pool.getConnection(); const cq = conn.query;
  conn.query = async (sql, p) => { if (boom && /^INSERT INTO insurance_members/.test(String(sql))) throw new Error("ER_DISK_FULL"); return cq(sql, p); };
  const r = await H.run(R.handlers["POST /upload"], { user: { id: 1 }, tokenHash: "s", body: { token: tok, rows: rowsOf(2, "e") } });
  boom = false;
  assert.strictEqual(r.status, 500);
  assert.ok(st.members.some((m) => m.batch === other), "batch فرایند دیگر نباید پاک شود");
  assert.strictEqual((await H.run(R.handlers["POST /upload"], { user: { id: 1 }, tokenHash: "s", body: { token: tok, rows: [] } })).status, 403, "توکن باید باطل شده باشد");
  pool.query = origQuery;
};

// ---------------------------------------------------------------------------- راه‌اندازی هم‌زمان
exports["بند ۴۷/راه‌اندازی: مدیر پیش‌فرض فقط یک بار ساخته می‌شود؛ ER_DUP_ENTRY (فرایند هم‌زمان) راه‌اندازی را نمی‌شکند"] = async () => {
  const { seedDefaultAdmin } = H.load("ensureTables.js");
  const users = []; let inserts = 0;
  const mk = (gateP) => ({ async query(sql) {
    if (/^SELECT COUNT/.test(sql)) { const n = users.length; if (gateP) await gateP; return [[{ n }]]; }
    if (/^INSERT INTO users/.test(sql)) { inserts++; if (users.some((u) => u === "admin")) throw Object.assign(new Error("Duplicate entry 'admin' for key 'username'"), { code: "ER_DUP_ENTRY" }); users.push("admin"); return [{ affectedRows: 1 }]; }
    throw new Error("unhandled " + sql);
  } });
  const g = gate();
  const logs = []; const origLog = console.log; console.log = (...a) => logs.push(a.join(" "));
  try {
    const p1 = seedDefaultAdmin(mk(g.p)), p2 = seedDefaultAdmin(mk(g.p));   // هر دو n=0 را می‌بینند
    g.open();
    const res = await Promise.all([p1, p2]);
    assert.deepStrictEqual(res.slice().sort(), [false, true], "دقیقاً یک فرایند مدیر را می‌سازد و دیگری false می‌گیرد");
  } finally { console.log = origLog; }
  assert.deepStrictEqual(users, ["admin"]);
  assert.strictEqual(inserts, 2, "هر دو تلاش کردند");
  assert.strictEqual(logs.filter((l) => /مدیر پیش‌فرض ساخته شد/.test(l)).length, 1, "پیام ساخت مدیر فقط یک بار");
};

exports["بند ۴۷/راه‌اندازی: seedDefaultAdmin وقتی کاربر هست چیزی درج نمی‌کند و خطاهای دیگر را پنهان نمی‌کند"] = async () => {
  const { seedDefaultAdmin } = H.load("ensureTables.js");
  const log = [];
  assert.strictEqual(await seedDefaultAdmin({ async query(sql) { log.push(sql); return [[{ n: 3 }]]; } }), false);
  assert.strictEqual(log.length, 1, "فقط COUNT");
  await assert.rejects(seedDefaultAdmin({ async query(sql) {
    if (/^SELECT COUNT/.test(sql)) return [[{ n: 0 }]];
    throw Object.assign(new Error("Unknown column 'x'"), { code: "ER_BAD_FIELD_ERROR" });
  } }), /Unknown column/);
};

// ---------------------------------------------------------------------------- فهرست وضعیت درون‌فرایندی (ممیزی زنده)
// هر وضعیتِ قابل‌تغییر در سطح ماژول که می‌تواند بین فرایندها فرق کند باید اینجا دسته‌بندی شود؛ مورد تازه ← تست می‌شکند تا بازبینی شود (PLAN بند ۴۷، README «اجرای چندفرایندی»).
const PER_PROCESS_STATE = {
  "app.js|autoBackup": "تایمر پشتیبان خودکار هر فرایند؛ ساخت پشتیبان با قفل MySQL هم‌زمان نمی‌شود",
  "personnelIndex.js|cache": "نمایهٔ جست‌وجو؛ فرایند دیگر حداکثر ~۲ ثانیه (COUNT/MAX(updated_at)) و در بدترین حالت ۶۰ ثانیه دیر می‌بیند",
  "routes/admin.js|busy": "فقط جلوی دو بازنشانی هم‌زمان در همین فرایند؛ پاک‌سازی ایدمپوتنت و مدیر-محور، با رمز تأیید",
  "routes/insurance.js|cache": "با مقایسهٔ batch با insurance_files در هر درخواست همیشه با دیتابیس هم‌خوان می‌شود",
  "routes/insurance.js|UPLOADS": "ثبت بارگذاری در جریان؛ تکه‌های یک بارگذاری باید به همان فرایند برسند. پاک‌سازی بین‌فرایندی با سنِ داخل شناسه امن شده است",
  "routes/photos.js|cache": "فهرست پوشهٔ عکس‌ها با TTL ۳۰ ثانیه از دیسک؛ بی‌خطر",
  "routes/auth.js|setInterval": "جاروی ردیف‌های منقضی محدودکنندهٔ ورود؛ شمارنده‌ها خودشان per-process اند (سقف مؤثر ×تعداد فرایند)",
  "dbLock.js|states": "وضعیت قفل هر اتصال (WeakMap به همان شیء اتصال)؛ فقط درون همان فرایند معنی دارد، خودِ قفل در MySQL است و با بسته‌شدن اتصال آزاد می‌شود",
  "backup.js|setInterval": "نوبت پشتیبان خودکار هر فرایند؛ قفل MySQL و بررسی «آخرین پشتیبان» جلوی تکرار را می‌گیرد",
  "deductionSummary.js|setTimeout": "یک‌بار-پس-از-راه‌اندازی؛ بازسازی ایدمپوتنت، دو فرایند هم‌زمان فقط کار تکراری می‌کنند",
};
exports["بند ۴۷/ممیزی: هر وضعیت قابل‌تغییر سطح ماژول در server/ در فهرست PER_PROCESS_STATE دسته‌بندی شده است (و هر ورودی فهرست هنوز وجود دارد)"] = async () => {
  const found = new Set();
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name === "node_modules") continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    if (!e.name.endsWith(".js")) continue;
    const rel = path.relative(SRV, p).split(path.sep).join("/");
    if (rel.startsWith("migrations/") || rel === "setup-db.js" || rel === "migrate.js" || rel === "routeTable.js") continue;   // CLI / ابزار؛ وضعیت مشترکی ندارند
    for (const line of fs.readFileSync(p, "utf8").split("\n")) {
      let m;
      if ((m = /^(?:let|var)\s+([A-Za-z_$][\w$]*)/.exec(line))) found.add(`${rel}|${m[1]}`);
      else if ((m = /^const\s+([A-Za-z_$][\w$]*)\s*=\s*new\s+(?:Map|Set|WeakMap)\(\s*\)/.exec(line))) found.add(`${rel}|${m[1]}`);
      if (/\bsetInterval\(/.test(line)) found.add(`${rel}|setInterval`);
      if (/^\s*(?:const\s+\w+\s*=\s*)?setTimeout\(async/.test(line) || /^  setTimeout\(async/.test(line)) found.add(`${rel}|setTimeout`);
    }
  } };
  walk(SRV);
  const unknown = [...found].filter((k) => !(k in PER_PROCESS_STATE));
  assert.deepStrictEqual(unknown, [], "وضعیت درون‌فرایندی تازه: " + unknown.join(", ") + " ← اثرش را با چند فرایند بررسی و در PER_PROCESS_STATE (و README) ثبت کنید");
  const stale = Object.keys(PER_PROCESS_STATE).filter((k) => !found.has(k));
  assert.deepStrictEqual(stale, [], "ورودی‌های بی‌مصرف در فهرست: " + stale.join(", "));
};

exports["بند ۴۷/مستندات: README بخش «اجرای چندفرایندی» را دارد و محدودیت‌های باقی‌مانده را می‌گوید"] = async () => {
  const readme = fs.readFileSync(path.join(SRV, "..", "README.md"), "utf8");
  const i = readme.indexOf("\n## اجرای چندفرایندی");
  assert.ok(i >= 0, "عنوان «## اجرای چندفرایندی» در README نیست");
  const next = readme.indexOf("\n## ", i + 5);
  const section = readme.slice(i, next < 0 ? undefined : next);
  for (const must of ["محدودکنندهٔ ورود", "نمایهٔ جست‌وجوی پرسنل", "بارگذاری بیمه", "GET_LOCK", "پشتیبان", "۵۰۳", "fail-closed"]) assert.ok(section.includes(must), `README: «${must}» در بخش چندفرایندی نیست`);
};
