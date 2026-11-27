// «ثبت جدید» اشتباهی: کسی که در دوره‌های قبل/لاگ‌های قبلی بوده نباید old_status خالی بگیرد
const assert = require("assert");
const H = require("./helpers");
const { previousStatusMap } = require("../server/statusHistoryLookup");
const { syncPersonnelFromPeriod } = require("../server/personnelSync");

// دیتابیس ساختگی: personnel فعلی، لاگ‌ها و people دوره‌های دیگر
function fakeConn({ personnel = [], logs = [], people = [], period = { active_file: "a", retiree_file: "r" }, cur = [], ret = [] }) {
  const inserted = [], logRows = [];
  return { inserted, logRows, async query(sql, params) {
    const s = sql.replace(/\s+/g, " ");
    if (/FROM periods WHERE id/.test(s)) return [[period]];
    if (/FROM people WHERE period_id = \? AND kind = 'active'/.test(s)) return [cur];
    if (/FROM people WHERE period_id = \? AND kind = 'retiree'/.test(s)) return [ret];
    if (/FROM personnel_status_log l JOIN/.test(s)) return [logs.filter((l) => params[0].includes(l.code))];
    if (/FROM people p JOIN periods/.test(s)) return [people.filter((p) => params[0].includes(p.code))];
    if (/SELECT code, status FROM personnel WHERE code IN/.test(s)) return [personnel.filter((p) => params.includes(p.code))];
    if (/SELECT code, first_name/.test(s)) return [[]];
    if (/code NOT IN/.test(s)) return [[]];
    if (/^INSERT INTO personnel_status_log/.test(s)) { logRows.push(...params[0]); return [{}]; }
    if (/^INSERT INTO personnel /.test(s)) { inserted.push(params[0]); return [{ affectedRows: 1 }]; }
    return [{}];
  } };
}

exports["سابقهٔ دوره‌های قبل: کد در personnel نیست ولی در فایل حقوق دورهٔ دیگر بوده ← وضعیت قبلی از همان دوره"] = async () => {
  const q = fakeConn({ people: [
    { code: "111", kind: "active", data: "{}" }, { code: "222", kind: "retiree", data: JSON.stringify({ heir: 0 }) },
    { code: "333", kind: "retiree", data: JSON.stringify({ heir: 2 }) }] });
  const m = await previousStatusMap(q, ["111", "222", "333", "999"], { excludePeriodId: 5 });
  assert.deepStrictEqual([...m.entries()], [["111", "شاغل"], ["222", "بازنشسته"], ["333", "وظیفه بگیر"]]);
  assert.ok(!m.has("999"), "فرد بدون سابقه واقعاً جدید است");
};

exports["سابقهٔ لاگ بر حضور در دوره‌ها مقدم است"] = async () => {
  const q = fakeConn({ logs: [{ code: "111", new_status: "قطع رابطه" }], people: [{ code: "111", kind: "active", data: "{}" }] });
  const m = await previousStatusMap(q, ["111"]);
  assert.strictEqual(m.get("111"), "قطع رابطه");
};

exports["sync دوره: فرد سابقه‌دار «ثبت جدید» لاگ نمی‌شود؛ فرد واقعاً جدید می‌شود"] = async () => {
  const q = fakeConn({ cur: [{ code: "111", name: "الف ب", national_id: "1" }, { code: "777", name: "ج د", national_id: "2" }], ret: [],
    people: [{ code: "111", kind: "active", data: "{}" }] });
  const r = await syncPersonnelFromPeriod(q, 9);
  assert.deepStrictEqual(q.logRows, [["777", "", "شاغل", 9]], "فقط ۷۷۷ جدید است");
  assert.strictEqual(r.changed, 1);
};

exports["sync دوره: سابقه‌دار با وضعیت متفاوت، تغییر واقعی (قبلی ← جدید) ثبت می‌شود"] = async () => {
  const q = fakeConn({ cur: [{ code: "222", name: "الف ب", national_id: "1" }], ret: [],
    people: [{ code: "222", kind: "retiree", data: JSON.stringify({ heir: 0 }) }] });
  await syncPersonnelFromPeriod(q, 9);
  assert.deepStrictEqual(q.logRows, [["222", "بازنشسته", "شاغل", 9]]);
};
