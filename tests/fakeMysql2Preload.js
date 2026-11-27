"use strict";
// پیش‌بارگذار (node -r) فقط برای آزمون server/setup-db.js: mysql2/promise و dotenv را با موتور ساختگی FakeMysql عوض می‌کند.
// هیچ اتصال واقعی ساخته نمی‌شود. متغیرهای محیطی:
//   FAKE_STATE   مسیر JSON وضعیت (اگر هست بار می‌شود؛ در پایان نوشته می‌شود) ← امکان «اجرای دوم» در فرایند جدید
//   FAKE_LOG     مسیر JSON گزارش فراخوانی‌ها      FAKE_DENY  مثلاً "ALTER"      FAKE_DB_EXISTS  "0" ← پایگاه‌داده هنوز نیست
const Module = require("module");
const fs = require("fs");
const { FakeMysql } = require("./fakeMysql");

const deny = (process.env.FAKE_DENY || "").split(",").filter(Boolean);
const st = process.env.FAKE_STATE;
const fake = st && fs.existsSync(st) ? FakeMysql.fromSnapshot(JSON.parse(fs.readFileSync(st, "utf8")), { deny }) : new FakeMysql({ deny });
const calls = [];
let dbCreated = false;

const mysql = {
  async createConnection(o) {
    calls.push({ kind: "connect", database: o.database || null, multipleStatements: !!o.multipleStatements });
    if (o.database && process.env.FAKE_DB_EXISTS === "0" && !dbCreated) { const e = new Error("Unknown database"); e.code = "ER_BAD_DB_ERROR"; throw e; }
    if (o.database) fake.dbSelected = true;
    return {
      async query(sql) {
        calls.push({ kind: "query", bytes: sql.length, hasCreateDatabase: /CREATE DATABASE/i.test(sql), statements: sql.split(";").length });
        if (/^SELECT VERSION/i.test(sql)) return [[{ v: "8.0.0-fake" }]];
        if (/^USE /i.test(sql)) { fake.dbSelected = true; return [{}]; }
        if (/information_schema\.TABLES/.test(sql)) return [[{ c: fake.tables.size }]];
        if (/CREATE DATABASE/i.test(sql)) dbCreated = true;
        fake.exec(sql);
        return [[], []];
      },
      async end() {},
    };
  },
};

const orig = Module._load;
Module._load = function (request) {
  if (request === "dotenv") return { config() {} };
  if (request === "mysql2/promise") return mysql;
  return orig.apply(this, arguments);
};
process.on("exit", () => {
  if (st) fs.writeFileSync(st, JSON.stringify(fake.snapshot()));
  if (process.env.FAKE_LOG) fs.writeFileSync(process.env.FAKE_LOG, JSON.stringify({ calls, log: fake.log }));
});
