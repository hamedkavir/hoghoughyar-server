// تطبیق پرسنل (personnelKey.js / personnelSync.js): کد ۸ رقمی ← مبنای کد پرسنلی؛ کمتر/بیشتر از ۸ رقم ← مبنا کد ملیِ همان ردیف.
// کدِ نامعتبر هرگز کلید یکتا نیست و فرد دیگری را جایگزین نمی‌کند؛ کد ملی مبهم/تکراری ← بدون تطبیق خودکار + گزارش.
const assert = require("assert");
const { isStandardCode, personKey, resolveNonStandardCodes, remapPeopleCodes } = require("../server/personnelKey");
const { syncPersonnelFromPeriod } = require("../server/personnelSync");

const N1 = "1234567891", N2 = "9876543210", N3 = "5599865691", N4 = "1111111111";
const person = (code, nid, first, last, status = "بازنشسته") => ({ code, national_id: nid, first_name: first, last_name: last, status, ledger: "", shaba: "", bank_account: "", bank_name: "صادرات" });

// دیتابیس ساختگی برای syncPersonnelFromPeriod (هر دو فایل شاغلین/بازنشستگان ثبت شده‌اند)
function rig({ personnel = [], active = [], retiree = [] }) {
  const out = { inserted: [], updates: [], notIn: [], log: [] };
  const q = async (sql, p) => {
    sql = String(sql).replace(/\s+/g, " ").trim(); out.log.push(sql);
    if (/FROM periods WHERE id/.test(sql)) return [[{ active_file: "a", retiree_file: "r" }]];
    if (/AND kind = 'active'/.test(sql)) return [active];
    if (/AND kind = 'retiree'/.test(sql)) return [retiree];
    if (/^SELECT code, national_id FROM personnel WHERE/.test(sql)) {
      const byNid = /national_id IN/.test(sql), nids = byNid ? p[0] : [], codes = byNid ? p[1] : p[0];
      return [personnel.filter((r) => nids.includes(r.national_id) || codes.includes(r.code)).map((r) => ({ code: r.code, national_id: r.national_id }))];
    }
    if (/^SELECT code, status FROM personnel WHERE code IN/.test(sql)) return [personnel.filter((r) => p.includes(r.code)).map((r) => ({ code: r.code, status: r.status }))];
    if (/^SELECT code, first_name/.test(sql)) return [personnel.filter((r) => p[0].includes(r.code))];
    if (/code NOT IN/.test(sql)) { out.notIn.push(p); return [[]]; }
    if (/^INSERT INTO personnel_status_log/.test(sql)) return [{}];
    if (/^INSERT INTO personnel /.test(sql)) { out.inserted.push({ code: p[0], first: p[1], last: p[2], nid: p[3] }); return [{ affectedRows: 1 }]; }
    if (/^UPDATE personnel SET/.test(sql)) { out.updates.push([sql, p]); return [{}]; }
    return [[]];
  };
  out.conn = { query: q };
  return out;
}
const ret = (code, name, nid) => ({ code, name, national_id: nid, data: JSON.stringify({ heir: 0 }) });

exports["تطبیق پرسنل/۱: کد کمتر از ۸ رقم ← با کد ملیِ همان ردیف به فرد موجود وصل می‌شود؛ ردیف تازه با کد غلط ساخته نمی‌شود"] = async () => {
  const db = rig({ personnel: [person("11110001", N1, "علی", "احمدی")], retiree: [ret("1234567", "علی احمدی", N1)] });
  const r = await syncPersonnelFromPeriod(db.conn, 5);
  assert.deepStrictEqual(db.inserted.map((x) => [x.code, x.nid]), [["11110001", N1]]);
  assert.deepStrictEqual(r.codeFixes, [{ from: "1234567", to: "11110001", nid: N1 }]);
  assert.deepStrictEqual(r.badCodes, []); assert.deepStrictEqual(r.ambiguousCodes, []);
  assert.deepStrictEqual(db.updates, [], "نام/کد ملی/بانک بدون تغییر ← بدون UPDATE");
  assert.ok(db.notIn[0].includes("11110001"), "فرد وصل‌شده قطع رابطه نمی‌شود");
  // سطح remapPeopleCodes (مسیر import/bulk-update)
  const people = [{ code: "1234567", nationalId: N1 }];
  const m = await remapPeopleCodes(db.conn, people);
  assert.strictEqual(people[0].code, "11110001"); assert.deepStrictEqual(m.fixed, [{ from: "1234567", to: "11110001", nid: N1 }]);
};

exports["تطبیق پرسنل/۲: کد بیشتر از ۸ رقم ← با کد ملیِ همان ردیف به فرد موجود وصل می‌شود (ارقام فارسی و کد ملی ۹ رقمی هم)"] = async () => {
  const db = rig({ personnel: [person("22220002", "0123456789", "رضا", "کریمی")], retiree: [ret("394927723", "رضا کریمی", "123456789")] });   // کد ملی بدون صفر ابتدا
  const r = await syncPersonnelFromPeriod(db.conn, 5);
  assert.deepStrictEqual(db.inserted.map((x) => x.code), ["22220002"]);
  assert.deepStrictEqual(r.codeFixes, [{ from: "394927723", to: "22220002", nid: "0123456789" }]);
  const people = [{ code: "۱۲۳۴۵۶۷۸۹", nationalId: "۱۲۳۴۵۶۷۸۹" }];   // ۹ رقم فارسی
  const m = await remapPeopleCodes(db.conn, people);
  assert.strictEqual(people[0].code, "22220002"); assert.strictEqual(m.fixed.length, 1);
};

exports["تطبیق پرسنل/۳: دو ردیف با کد نامعتبر یکسان ولی کد ملی متفاوت ← هرکدام به فرد خودش؛ اطلاعات هم را جایگزین نمی‌کنند"] = async () => {
  const personnel = [person("11110001", N1, "علی", "احمدی"), person("11110002", N2, "رضا", "کریمی")];
  const retiree = [ret("1234567", "علی احمدی", N1), ret("1234567", "رضا کریمی", N2)];
  const db = rig({ personnel, retiree });
  const r = await syncPersonnelFromPeriod(db.conn, 5);
  assert.deepStrictEqual(db.inserted.map((x) => [x.code, x.first, x.last, x.nid]), [["11110001", "علی", "احمدی", N1], ["11110002", "رضا", "کریمی", N2]]);
  assert.deepStrictEqual(db.updates, [], "هیچ فردی با اطلاعات دیگری به‌روز نشود");
  assert.deepStrictEqual(r.codeFixes.map((x) => [x.from, x.to, x.nid]), [["1234567", "11110001", N1], ["1234567", "11110002", N2]]);
  assert.deepStrictEqual(db.notIn[0].slice().sort(), ["11110001", "11110002"]);
  // کلید Map جفتِ (کد، کد ملی) است؛ remapPeopleCodes هم همین‌طور
  const people = [{ code: "1234567", nationalId: N1 }, { code: "1234567", nationalId: N2 }];
  const m = await remapPeopleCodes(db.conn, people);
  assert.deepStrictEqual(people.map((p) => p.code), ["11110001", "11110002"]);
  assert.strictEqual(m.fixed.length, 2);
  const k = await resolveNonStandardCodes(db.conn, people.map((p) => ({ code: "1234567", nid: p.nationalId })));
  assert.strictEqual(k.matched.get(personKey("1234567", N1)).code, "11110001");
  assert.strictEqual(k.matched.get(personKey("1234567", N2)).code, "11110002");
};

exports["تطبیق پرسنل/۴: کد پرسنلی معتبر ۸ رقمی و قالب وارثان دست‌نخورده می‌ماند و مبنایش کد پرسنلی است (حتی اگر کد ملی به فرد دیگری برسد)"] = async () => {
  const heirCode = `33330003-${N4}`;
  assert.ok(isStandardCode("11110001") && isStandardCode("۱۱۱۱۰۰۰۱") && isStandardCode(heirCode));
  // کد ملیِ ردیف ۸ رقمی در personnel مال فرد دیگری است؛ باز هم تطبیق با کد پرسنلی است نه کد ملی
  const db = rig({ personnel: [person("11110001", N1, "علی", "احمدی"), person("44440004", N2, "رضا", "کریمی")],
    retiree: [ret("11110001", "علی احمدی", N2), ret(heirCode, "ورثه", N4)] });
  const r = await syncPersonnelFromPeriod(db.conn, 5);
  assert.deepStrictEqual(db.inserted.map((x) => x.code), ["11110001", heirCode]);
  assert.deepStrictEqual([r.codeFixes, r.badCodes, r.ambiguousCodes], [[], [], []]);
  assert.ok(!db.log.some((s) => /FROM personnel WHERE national_id IN|FROM personnel WHERE code IN \(\?\) *$/.test(s) && /national_id IN/.test(s)), "برای کد معتبر جست‌وجوی کد ملی انجام نمی‌شود");
  const people = [{ code: "11110001", nationalId: N2 }, { code: heirCode, nationalId: N4 }];
  const m = await remapPeopleCodes(db.conn, people);
  assert.deepStrictEqual(people.map((p) => p.code), ["11110001", heirCode]);
  assert.deepStrictEqual([m.fixed, m.unmatched, m.skipped], [[], [], []]);
};

exports["تطبیق پرسنل/۵: کد ملی تکراری یا مبهم ← بدون اتصال اشتباه، بدون نوشتن، گزارش با دلیل؛ افراد احتمالی قطع رابطه نمی‌شوند"] = async () => {
  // الف) دو فرد در personnel با یک کد ملی
  let db = rig({ personnel: [person("11110001", N1, "علی", "احمدی"), person("55550005", N1, "علی", "احمدی"), person("66660006", N4, "نیلوفر", "صدری")],
    retiree: [ret("1234567", "علی احمدی", N1), ret("66660006", "نیلوفر صدری", N4)] });   // ردیف استاندارد دوم: مرحلهٔ «قطع رابطه» اجرا شود
  let r = await syncPersonnelFromPeriod(db.conn, 5);
  assert.deepStrictEqual(db.inserted.map((x) => x.code), ["66660006"], "هیچ‌کدام از دو فرد هم‌کدملی نباید انتخاب/جایگزین شود");
  assert.deepStrictEqual(r.codeFixes, []);
  assert.deepStrictEqual(r.ambiguousCodes.map((x) => [x.code, x.nid, x.reason, x.candidates.slice().sort()]), [["1234567", N1, "duplicate_nid", ["11110001", "55550005"]]]);
  assert.ok(r.ambiguousCodes[0].message);
  assert.ok(db.notIn[0].includes("11110001") && db.notIn[0].includes("55550005"), "افراد احتمالی نباید به‌اشتباه قطع رابطه شوند");
  // ب) همان کد نامعتبر برای دو کد ملیِ بدون فرد در personnel ← هیچ‌کدام نوشته نمی‌شود
  db = rig({ retiree: [ret("1234567", "الف", N1), ret("1234567", "ب", N2)] });
  r = await syncPersonnelFromPeriod(db.conn, 5);
  assert.deepStrictEqual(db.inserted, []);
  assert.deepStrictEqual(r.ambiguousCodes.map((x) => x.reason), ["same_code_different_nid", "same_code_different_nid"]);
  // پ) یک کد ملی با دو کد نامعتبر متفاوت در یک فایل (و بدون فرد در personnel)
  db = rig({ retiree: [ret("1234567", "الف", N3), ret("7654321", "الف", N3)] });
  r = await syncPersonnelFromPeriod(db.conn, 5);
  assert.deepStrictEqual(db.inserted, []);
  assert.deepStrictEqual(r.ambiguousCodes.map((x) => x.reason), ["duplicate_nid_in_file", "duplicate_nid_in_file"]);
  // ت) کد نامعتبر در personnel مال فردی با کد ملی دیگر است ← آن فرد جایگزین نمی‌شود
  db = rig({ personnel: [person("1234567", N2, "رضا", "کریمی")], retiree: [ret("1234567", "علی احمدی", N1)] });
  r = await syncPersonnelFromPeriod(db.conn, 5);
  assert.deepStrictEqual(db.inserted, []); assert.deepStrictEqual(db.updates, []);
  assert.deepStrictEqual(r.ambiguousCodes.map((x) => [x.code, x.reason]), [["1234567", "code_owned_by_other"]]);
  // ث) بدون مبهم‌بودن (کد ملی یکتا و بدون فرد موجود) رفتار قبلی حفظ است: با همان کد ساخته می‌شود و در badCodes گزارش می‌شود
  db = rig({ retiree: [ret("1234567", "الف", N3)] });
  r = await syncPersonnelFromPeriod(db.conn, 5);
  assert.deepStrictEqual(db.inserted.map((x) => [x.code, x.nid]), [["1234567", N3]]);
  assert.deepStrictEqual([r.badCodes, r.ambiguousCodes], [["1234567"], []]);
  // ج) remapPeopleCodes: ردیفِ ردشده کد خالی می‌گیرد (مصرف‌کنندگان ردیف بدون کد را رد می‌کنند) و در unmatched با skipped گزارش می‌شود
  db = rig({ personnel: [person("11110001", N1, "علی", "احمدی"), person("55550005", N1, "علی", "احمدی")] });
  const people = [{ code: "1234567", nationalId: N1 }, { code: "12345678", nationalId: N1 }];
  const m = await remapPeopleCodes(db.conn, people);
  assert.deepStrictEqual(people.map((p) => p.code), ["", "12345678"], "کد معتبر دست‌نخورده");
  assert.deepStrictEqual(m.fixed, []);
  assert.deepStrictEqual(m.skipped.map((x) => [x.code, x.nid, x.reason, x.skipped]), [["1234567", N1, "duplicate_nid", true]]);
  assert.deepStrictEqual(m.unmatched.map((x) => x.code), ["1234567"]);
};
