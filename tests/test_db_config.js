// سقف اتصال استخر MySQL با DB_CONNECTION_LIMIT (server/dbConfig.js، server/db.js) — نسخهٔ ۱۲۲، بند ۴۵ PLAN.md
// بدون MySQL: mysql2 در تست‌های db.js با نمونهٔ ساختگی جایگزین می‌شود؛ app.js در یک فرایند جدا و فقط تا نقطهٔ رد شدن اجرا می‌شود.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const Module = require("module");
const { spawnSync } = require("child_process");
const H = require("./helpers");

const SRV = H.SRV;
const cfg = () => require(path.join(SRV, "dbConfig.js"));
const ENV_KEY = "DB_CONNECTION_LIMIT";

const throwsInvalid = (fn, tag) => assert.throws(fn, (e) => e instanceof Error && e.code === "INVALID_DB_CONNECTION_LIMIT" && e.message.includes(ENV_KEY), tag);

exports["بند ۴۵/dbConfig: تنظیم‌نشده، null، خالی یا فقط فاصله ← پیش‌فرض ۱۰"] = async () => {
  const { parseConnectionLimit, DEFAULT_CONNECTION_LIMIT } = cfg();
  assert.strictEqual(DEFAULT_CONNECTION_LIMIT, 10);
  for (const v of [undefined, null, "", " ", "   ", "\t", "\n"]) assert.strictEqual(parseConnectionLimit(v), 10, JSON.stringify(v));
};

exports["بند ۴۵/dbConfig: مقدارهای معتبر (۱ تا ۱۰۰؛ با فاصلهٔ دو سر؛ صفر ابتدایی) عدد صحیح برمی‌گردانند"] = async () => {
  const { parseConnectionLimit, MIN_CONNECTION_LIMIT, MAX_CONNECTION_LIMIT } = cfg();
  assert.strictEqual(MIN_CONNECTION_LIMIT, 1);
  assert.strictEqual(MAX_CONNECTION_LIMIT, 100);
  const cases = { "1": 1, "2": 2, "10": 10, "25": 25, "99": 99, "100": 100, " 25 ": 25, "\t7\n": 7, "010": 10, "0100": 100, "007": 7 };
  for (const [raw, want] of Object.entries(cases)) {
    const got = parseConnectionLimit(raw);
    assert.strictEqual(got, want, JSON.stringify(raw));
    assert.strictEqual(typeof got, "number");
  }
  assert.strictEqual(parseConnectionLimit(25), 25);   // خود برنامه رشته می‌دهد، ولی عدد هم نباید خراب شود
};

exports["بند ۴۵/dbConfig: مقدارهای نامعتبر با کد INVALID_DB_CONNECTION_LIMIT رد می‌شوند (نه بازگشت بی‌صدا به پیش‌فرض)"] = async () => {
  const { parseConnectionLimit } = cfg();
  const badValues = [
    "0", "-1", "-10", "101", "150", "1000", "1000000", "99999999999999999999", "9".repeat(400),   // صفر، منفی، بیش از سقف، عدد غیرایمن
    "10.5", "10.0", ".5", "1e1", "1E1", "0x10", "0b11", "+5", "1_0", "10,5", "1 0", "10 20",       // غیرِ «فقط رقم ده‌دهی»
    "abc", "ten", "NaN", "Infinity", "-Infinity", "null", "undefined", "true", "false",              // متن
    "۱۰", "١٠", "10٫5",                                                                               // ارقام فارسی/عربی
    "10px", "10;", "'10'", "\"10\"", "10\n20", "--", "-", "+", ".", "،",
  ];
  for (const raw of badValues) throwsInvalid(() => parseConnectionLimit(raw), JSON.stringify(raw.length > 20 ? raw.slice(0, 20) + "…" : raw));
  for (const raw of [NaN, Infinity, 0, -5, 10.5, 101, true, {}, []]) throwsInvalid(() => parseConnectionLimit(raw), String(raw));
};

exports["بند ۴۵/dbConfig: پیام خطا نام متغیر، مقدار، بازه و راه‌حل را دارد؛ مقدار طولانی/چندخطی کوتاه و امن نمایش داده می‌شود"] = async () => {
  const { parseConnectionLimit } = cfg();
  let e;
  try { parseConnectionLimit("abc"); } catch (x) { e = x; }
  assert.ok(e, "باید خطا بدهد");
  for (const part of ["DB_CONNECTION_LIMIT", "\"abc\"", "1", "100", "10", ".env"]) assert.ok(e.message.includes(part), part + " در پیام نیست: " + e.message);
  try { parseConnectionLimit("5".repeat(500)); } catch (x) { e = x; }
  assert.ok(e.message.length < 400, "پیام نباید مقدار ۵۰۰ رقمی را کامل چاپ کند");
  try { parseConnectionLimit("10\nFAKE_LINE=1"); } catch (x) { e = x; }
  assert.ok(!e.message.includes("\n"), "پیام باید تک‌خطی بماند (JSON.stringify خط جدید را escape می‌کند)");
};

exports["بند ۴۵/dbConfig: connectionLimitFromEnv فقط DB_CONNECTION_LIMIT را می‌خواند و env خالی/تعریف‌نشده را می‌پذیرد"] = async () => {
  const { connectionLimitFromEnv } = cfg();
  assert.strictEqual(connectionLimitFromEnv({}), 10);
  assert.strictEqual(connectionLimitFromEnv(undefined), 10);
  assert.strictEqual(connectionLimitFromEnv({ DB_CONNECTION_LIMIT: "30" }), 30);
  assert.strictEqual(connectionLimitFromEnv({ DB_CONNECTION_LIMIT: "", DB_PORT: "99999", SORT_BUFFER_SIZE: "x" }), 10);   // متغیرهای دیگر بی‌اثرند
  throwsInvalid(() => connectionLimitFromEnv({ DB_CONNECTION_LIMIT: "0" }));
};

// بارگذاری db.js واقعی با mysql2 ساختگی. مسیر با پسوند «.js» داده می‌شود تا قلاب helpers.js (که «…/db» را به pool ساختگی می‌دهد) آن را نگیرد.
function loadRealDb(envValue) {
  const file = path.join(SRV, "db.js");
  const calls = [];
  const fakePool = { pool: { on() {} }, query: async () => [[], []], getConnection: async () => ({ query: async () => [[], []] }), end: async () => {} };
  const prevLoad = Module._load;
  const had = Object.prototype.hasOwnProperty.call(process.env, ENV_KEY), saved = process.env[ENV_KEY];
  Module._load = function (request) {
    if (request === "mysql2/promise") return { createPool: (o) => { calls.push(o); return fakePool; } };
    return prevLoad.apply(this, arguments);
  };
  if (envValue === undefined) delete process.env[ENV_KEY]; else process.env[ENV_KEY] = envValue;
  delete require.cache[file];
  try { require(file); }
  finally {
    Module._load = prevLoad;
    delete require.cache[file];
    if (had) process.env[ENV_KEY] = saved; else delete process.env[ENV_KEY];
  }
  return calls;
}

exports["بند ۴۵/db.js: بدون متغیر connectionLimit=10 (عدد) و بقیهٔ گزینه‌های استخر مثل قبل است"] = async () => {
  for (const unset of [undefined, ""]) {
    const calls = loadRealDb(unset);
    assert.strictEqual(calls.length, 1);
    const o = calls[0];
    assert.strictEqual(o.connectionLimit, 10);
    assert.strictEqual(typeof o.connectionLimit, "number");
    assert.strictEqual(o.waitForConnections, true);
    assert.strictEqual(o.queueLimit, 0);
    assert.strictEqual(o.decimalNumbers, true);
    assert.deepStrictEqual(Object.keys(o).sort(), ["connectionLimit", "database", "decimalNumbers", "host", "password", "port", "queueLimit", "user", "waitForConnections"]);
  }
};

exports["بند ۴۵/db.js: مقدار DB_CONNECTION_LIMIT به‌صورت عدد به createPool می‌رسد"] = async () => {
  for (const [raw, want] of [["1", 1], ["25", 25], [" 40 ", 40], ["100", 100]]) {
    const calls = loadRealDb(raw);
    assert.strictEqual(calls.length, 1, raw);
    assert.strictEqual(calls[0].connectionLimit, want, raw);
    assert.strictEqual(typeof calls[0].connectionLimit, "number", raw);
  }
  assert.ok(!(ENV_KEY in process.env) || process.env[ENV_KEY] !== "100", "تست نباید env را آلوده کند");
};

exports["بند ۴۵/db.js: مقدار نامعتبر هنگام بارگذاری خطا می‌دهد و هیچ استخری ساخته نمی‌شود"] = async () => {
  const calls = [];
  const file = path.join(SRV, "db.js");
  const prevLoad = Module._load;
  const had = Object.prototype.hasOwnProperty.call(process.env, ENV_KEY), saved = process.env[ENV_KEY];
  Module._load = function (request) {
    if (request === "mysql2/promise") return { createPool: (o) => { calls.push(o); return {}; } };
    return prevLoad.apply(this, arguments);
  };
  try {
    for (const raw of ["0", "101", "abc", "10.5", "1e1", "-3", "۱۰"]) {
      process.env[ENV_KEY] = raw;
      delete require.cache[file];
      throwsInvalid(() => require(file), raw);
    }
  } finally {
    Module._load = prevLoad;
    delete require.cache[file];
    if (had) process.env[ENV_KEY] = saved; else delete process.env[ENV_KEY];
  }
  assert.strictEqual(calls.length, 0, "با مقدار نامعتبر نباید createPool صدا زده شود");
};

exports["بند ۴۵/app.js: DB_CONNECTION_LIMIT نامعتبر با یک پیام روشن (بدون stack trace) و کد خروج ۱ متوقف می‌شود"] = async () => {
  // فقط تا نقطهٔ رد شدن اجرا می‌شود (بعد از dotenv، پیش از express/mysql2/مسیرها)؛ dotenv ساختگی است تا .env واقعی خوانده نشود.
  const code = [
    "const Module = require('module'); const orig = Module._load;",
    "Module._load = function (request) { if (request === 'dotenv') return { config() {} }; return orig.apply(this, arguments); };",
    "require(" + JSON.stringify(path.join(SRV, "app.js")) + ");",
  ].join("\n");
  for (const raw of ["abc", "0", "101", "10.5"]) {
    const r = spawnSync(process.execPath, ["-e", code], { env: { ...process.env, [ENV_KEY]: raw }, encoding: "utf8", timeout: 30000 });
    assert.strictEqual(r.status, 1, `${raw}: کد خروج — stderr: ${r.stderr}`);
    assert.ok(r.stderr.includes("DB_CONNECTION_LIMIT"), `${raw}: نام متغیر در پیام نیست: ${r.stderr}`);
    assert.ok(r.stderr.includes("راه‌اندازی سرور متوقف شد"), `${raw}: پیام راه‌اندازی نیست: ${r.stderr}`);
    assert.ok(!/\n\s+at /.test(r.stderr), `${raw}: نباید stack trace چاپ شود: ${r.stderr}`);
    assert.strictEqual(r.stdout, "", `${raw}: نباید چیزی در stdout چاپ شود`);
  }
};

exports["بند ۴۵/مستندات: .env.example و README متغیر را معرفی می‌کنند و مقدار نمونه معتبر و برابر پیش‌فرض است"] = async () => {
  const { parseConnectionLimit, DEFAULT_CONNECTION_LIMIT, MIN_CONNECTION_LIMIT, MAX_CONNECTION_LIMIT } = cfg();
  const envEx = fs.readFileSync(path.join(SRV, ".env.example"), "utf8");
  const m = envEx.match(/^#?\s*DB_CONNECTION_LIMIT=([^\s#]*)/m);
  assert.ok(m, ".env.example باید خط DB_CONNECTION_LIMIT را داشته باشد (کامنت‌شده/اختیاری)");
  assert.strictEqual(parseConnectionLimit(m[1]), DEFAULT_CONNECTION_LIMIT, "مقدار نمونه باید معتبر و برابر پیش‌فرض باشد");
  assert.ok(!/^DB_CONNECTION_LIMIT=/m.test(envEx), "در .env.example باید کامنت بماند تا کپی‌کردنش رفتار را عوض نکند");
  const readme = fs.readFileSync(path.join(SRV, "..", "README.md"), "utf8");
  assert.ok(readme.includes("DB_CONNECTION_LIMIT"), "README باید متغیر را معرفی کند");
  const faDigits = (n) => String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]);
  const line = readme.split("\n").find((l) => l.includes("DB_CONNECTION_LIMIT")) || "";
  assert.ok(line.includes(`${faDigits(MIN_CONNECTION_LIMIT)} تا ${faDigits(MAX_CONNECTION_LIMIT)}`), "README باید بازهٔ مجاز را کنار متغیر بگوید");
  assert.ok(line.includes(`پیش‌فرض ${faDigits(DEFAULT_CONNECTION_LIMIT)}`), "README باید پیش‌فرض را کنار متغیر بگوید");
};
