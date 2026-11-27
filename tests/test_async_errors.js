// یکدست‌سازی خطای هندلرهای async (server/asyncRoute.js) — نسخهٔ ۱۲۱، بند ۴۱ PLAN.md
// پیش از این، رد شدن `await pool.getConnection()` بیرون از try یا `await conn.rollback()` داخل catch
// یک unhandledRejection بود (Node ≥ 15 ← توقف کل سرور) و درخواست بی‌پاسخ می‌ماند.
const assert = require("assert");
const path = require("path");
const H = require("./helpers");

const AR = () => require(path.join(H.SRV, "asyncRoute.js"));
const quiet = async (fn) => { const o = console.error; const logs = []; console.error = (...a) => logs.push(a.join(" ")); try { await fn(); } finally { console.error = o; } return logs; };
const fakeRes = () => { const out = { status: 200, body: undefined }; const res = { headersSent: false, req: { method: "GET", originalUrl: "/x" },
  status(c) { out.status = c; return this; }, json(b) { out.body = b; this.headersSent = true; return this; } }; return { res, out }; };

exports["async/guardAsync: Promise ردشده ← همان پاسخ sendError (۵۰۰ db_error، پیام عمومی، لاگ)؛ UserError پیام و status خودش"] = async () => {
  const { guardAsync } = AR();
  const { UserError, GENERIC } = require(path.join(H.SRV, "errors.js"));
  let { res, out } = fakeRes();
  const logs = await quiet(() => guardAsync(async () => { throw Object.assign(new Error("ECONNREFUSED 127.0.0.1:3306"), { code: "ECONNREFUSED" }); })({}, res, () => {}));
  assert.strictEqual(out.status, 500);
  assert.deepStrictEqual(out.body, { error: "db_error", message: GENERIC });
  assert.ok(logs.some((l) => l.includes("ECONNREFUSED")), "جزئیات فقط در لاگ");
  ({ res, out } = fakeRes());
  await guardAsync(async () => { throw new UserError("کد نامعتبر", 409, "conflict"); })({}, res, () => {});
  assert.strictEqual(out.status, 409);
  assert.deepStrictEqual(out.body, { error: "conflict", message: "کد نامعتبر" });
};

exports["async/guardAsync: پاسخ رفته ← فقط لاگ؛ هندلر sync و هندلر خطا (۴ آرگومان) دست‌نخورده؛ دوبار پیچیده نمی‌شود"] = async () => {
  const { guardAsync } = AR();
  const { res, out } = fakeRes();
  const logs = await quiet(() => guardAsync(async (q, r) => { r.status(200).json({ ok: true }); throw new Error("بعد از پاسخ"); })({}, res, () => {}));
  assert.deepStrictEqual(out.body, { ok: true });
  assert.ok(logs.some((l) => l.includes("بعد از پاسخ")));
  const sync = (q, r, n) => 42;
  assert.strictEqual(guardAsync(sync)({}, res, () => {}), 42);
  const boom = () => { throw new Error("sync"); };
  assert.throws(() => guardAsync(boom)({}, res, () => {}), /sync/, "خطای sync مثل قبل به Express می‌رسد");
  const errMw = (err, req, r, next) => {};
  assert.strictEqual(guardAsync(errMw), errMw);
  const g = guardAsync(async () => {});
  assert.strictEqual(guardAsync(g), g);
  assert.strictEqual(g.length, 3);
};

exports["async/guardRouter: همهٔ هندلرهای get/post/put/patch/delete (و آرایه‌ها) پیچیده می‌شوند؛ هندلر موفق همان پاسخ را می‌دهد"] = async () => {
  const { guardRouter } = AR();
  const reg = {};
  const r = { get: (p, ...h) => { reg["GET " + p] = h; }, post: (p, ...h) => { reg["POST " + p] = h; }, use() {} };
  guardRouter(r); guardRouter(r);   // دوبار صدا زدن بی‌اثر است
  const mw = (q, s, n) => n();
  r.get("/a", mw, async (q, s) => s.json({ a: 1 }));
  r.post("/b", [mw, async () => { throw new Error("x"); }]);
  let { res, out } = fakeRes();
  assert.strictEqual((await H.run(reg["GET /a"], {})).body.a, 1);
  const b = reg["POST /b"][0];
  assert.ok(Array.isArray(b) && b.length === 2);
  ({ res, out } = fakeRes());
  await quiet(() => b[1]({}, res, () => {}));
  assert.strictEqual(out.status, 500);
};

exports["async/safeRollback: شکست rollback فقط لاگ می‌شود و false برمی‌گرداند؛ ورودی نامعتبر بی‌خطر"] = async () => {
  const { safeRollback } = AR();
  let n = 0;
  assert.strictEqual(await safeRollback({ rollback: async () => { n++; } }), true);
  assert.strictEqual(n, 1);
  let r;
  const logs = await quiet(async () => { r = await safeRollback({ rollback: async () => { throw new Error("Connection lost"); } }); });
  assert.strictEqual(r, false);
  assert.ok(logs.some((l) => l.includes("Connection lost")));
  assert.strictEqual(await safeRollback(null), false);
};

// pool ساختگی: getConnection رد می‌شود، یا query و rollback هر دو خطا می‌دهند
const failingPool = (mode) => {
  const st = { released: 0, rollbacks: 0 };
  const conn = { beginTransaction: async () => {}, commit: async () => {},
    query: async () => { throw Object.assign(new Error("PROTOCOL_CONNECTION_LOST"), { code: "PROTOCOL_CONNECTION_LOST" }); },
    rollback: async () => { st.rollbacks++; throw new Error("Can't add new command when connection is in closed state"); },
    release: () => { st.released++; } };
  return { st, pool: { query: conn.query, getConnection: async () => { if (mode === "noconn") throw Object.assign(new Error("Too many connections"), { code: "ER_CON_COUNT_ERROR" }); return conn; } } };
};

exports["async/مسیر واقعی: getConnection ناموفق ← ۵۰۰ db_error (قبلاً unhandledRejection و توقف سرور)"] = async () => {
  const { pool } = failingPool("noconn");
  H.setPool(pool);
  const m = H.load("routes/closings.js");
  const h = m.router.handlers["DELETE /advances/:id"];
  assert.ok(h, "هندلر حذف بستن مساعده");
  let out;
  const logs = await quiet(async () => { out = await H.run(h, { method: "DELETE", params: { id: "3" } }); });
  assert.strictEqual(out.status, 500);
  assert.strictEqual(out.body.error, "db_error");
  assert.ok(!JSON.stringify(out.body).includes("Too many"), "پیام داخلی به کاربر نمی‌رسد");
  assert.ok(logs.some((l) => l.includes("Too many connections")));
};

exports["async/مسیر واقعی: query و rollback هر دو ناموفق ← خطای اصلی پاسخ داده می‌شود و اتصال آزاد می‌شود"] = async () => {
  const { pool, st } = failingPool("broken");
  H.setPool(pool);
  const m = H.load("routes/closings.js");
  let out;
  const logs = await quiet(async () => { out = await H.run(m.router.handlers["DELETE /advances/:id"], { method: "DELETE", params: { id: "3" } }); });
  assert.strictEqual(out.status, 500);
  assert.strictEqual(out.body.error, "db_error");
  assert.strictEqual(st.rollbacks, 1);
  assert.strictEqual(st.released, 1, "finally همچنان release می‌کند");
  assert.ok(logs.some((l) => l.includes("PROTOCOL_CONNECTION_LOST")), "خطای اصلی لاگ می‌شود، نه فقط خطای rollback");
};

exports["async/همهٔ روترهای routes/*.js با asyncRouter ساخته شده‌اند و هیچ catch‌ای rollback محافظت‌نشده ندارد"] = async () => {
  const fs = require("fs");
  const dir = path.join(H.SRV, "routes");
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js"))) {
    const s = fs.readFileSync(path.join(dir, f), "utf8");
    assert.ok(!/express\.Router\(/.test(s), `${f}: express.Router() مستقیم`);
    assert.ok(!/catch \(\w+\) \{\s*await conn\.rollback\(\)/.test(s), `${f}: rollback محافظت‌نشده در catch`);
  }
};
