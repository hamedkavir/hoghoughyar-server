"use strict";
// آزمون نسخه‌های ۱۵۴ تا ۱۵۶ (بند ۶۶ PLAN.md): کد ملی امضاکنندگان تغییر امضاء، نام بانک از «تعریف بانک»
// و ستون «کد ملی مدیر» آموزشگاه‌ها.
// پیش از این هیچ آزمون خودکاری برای این نسخه‌ها نبود؛ رفتار فقط دستی/با مرورگر بررسی شده بود.
// این فایل کد واقعی را می‌سنجد:
//   - cleanSchool و cleanSig (از server/routes/schools.js، با pool ساختگی)
//   - هم‌خوانی ستون‌های کد ملی در schema.sql و server/ensureTables.js
//   - بخش‌های کلاینت: رقم کنترل کد ملی (اجرای تابع واقعی) و خواندن بانک‌ها از /api/banks
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const H = require("./helpers");

const schools = H.load("routes/schools");
const { cleanSchool, cleanSig } = schools;
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// pool ساختگی: همان دو پرسشی که cleanSig می‌زند
function sigPool({ school = { id: 1, account: "1234567890123" }, maxReg = "0" } = {}) {
  return {
    query: async (sql) => {
      if (/FROM schools WHERE id/.test(sql)) return [school ? [school] : []];
      if (/MAX\(CAST\(reg_no AS UNSIGNED\)\)/.test(sql)) return [[{ m: maxReg }]];
      throw new Error("پرسش نامنتظره در آزمون: " + sql);
    },
  };
}
// ورودی معتبر تغییر امضاء (بدون کد ملی) که هر آزمون می‌تواند یک فیلدش را عوض کند
const sig = (over = {}) => ({
  schoolId: 1, regNo: "", letterNo: "۱۲", reqDate: "1404/11/06", bankCode: "017", bankName: "بانک ملی",
  branch: "شعبهٔ مرکزی", account: "", managerCode: "1", managerName: "مدیر", teacherCode: "2",
  teacherName: "نمایندهٔ معلمان", parentsName: "نمایندهٔ انجمن اولیاء", ...over,
});

exports["آموزشگاه: اعتبارسنجی ورودی (کد، نام، کد ملی مدیر، شمارهٔ حساب)"] = () => {
  assert.strictEqual(cleanSchool({ code: "", name: "دبستان" }), "کد آموزشگاه را وارد کنید.");
  assert.strictEqual(cleanSchool({ code: "1", name: "" }), "نام آموزشگاه را وارد کنید.");
  assert.strictEqual(cleanSchool({ code: "1", name: "دبستان", managerNid: "12345" }), "کد ملی مدیر باید ۱۰ رقم باشد.");
  assert.strictEqual(cleanSchool({ code: "1", name: "دبستان", account: "1234" }), "شمارهٔ حساب باید دقیقاً ۱۳ رقم باشد.");

  const ok = cleanSchool({ code: "1", name: "دبستان", account: "1234567890123" });
  assert.strictEqual(typeof ok, "object");
  assert.strictEqual(ok.account, "1234567890123");
  assert.strictEqual(ok.manager_nid, "", "کد ملی خالی مجاز است");
  assert.strictEqual(ok.classes, 0, "تعداد کلاس پیش‌فرض صفر است");
};

exports["آموزشگاه v۱۵۶: ارقام فارسی، تکمیل کد ملی و نرمال‌سازی متن"] = () => {
  const o = cleanSchool({ code: "۱۲۳۴", name: "مدرسهي نمونه", managerNid: "۱۲۳۴۵۶۷۸", managerMobile: "9123456789" });
  assert.strictEqual(o.code, "1234", "ارقام فارسی به لاتین تبدیل می‌شوند");
  assert.strictEqual(o.name, "مدرسهی نمونه", "ي عربی به ی فارسی تبدیل می‌شود");
  assert.strictEqual(o.manager_nid, "0012345678", "کد ملی ۸ رقمی با دو صفر کامل می‌شود");
  assert.strictEqual(o.manager_mobile, "09123456789", "موبایل ۱۰ رقمی با ۹ شروع‌شده صفر اول می‌گیرد");
  assert.strictEqual(cleanSchool({ code: "1", name: "x", managerNid: "123456789" }).manager_nid, "0123456789", "کد ملی ۹ رقمی با یک صفر کامل می‌شود");
};

exports["تغییر امضاء: ثبت معتبر — شمارهٔ ثبت خودکار و شمارهٔ حساب از آموزشگاه"] = async () => {
  H.setPool(sigPool({ maxReg: "41" }));
  const o = await cleanSig(sig());
  assert.strictEqual(typeof o, "object", "ورودی معتبر نباید پیام خطا بدهد");
  assert.strictEqual(o.reg_no, "42", "شمارهٔ ثبت خالی ← بزرگ‌ترین شماره + ۱");
  assert.strictEqual(o.account, "1234567890123", "شمارهٔ حساب خالی از پروندهٔ آموزشگاه پر می‌شود");
  assert.strictEqual(o.letter_no, "12", "شمارهٔ نامه با ارقام لاتین ذخیره می‌شود");
  assert.deepStrictEqual([o.manager_nid, o.teacher_nid, o.parents_nid], ["", "", ""], "کد ملی اختیاری است");
  assert.strictEqual(o.school_id, 1);
};

exports["تغییر امضاء: پیام‌های خطا (آموزشگاه، تاریخ، کد ملی هر امضاکننده، فیلدهای لازم، حساب)"] = async () => {
  H.setPool(sigPool());
  assert.strictEqual(await cleanSig(sig({ schoolId: 0 })), "آموزشگاه را انتخاب کنید.");
  assert.strictEqual(await cleanSig(sig({ reqDate: "1404/1/6" })), "تاریخ درخواست باید به شکل ۱۴۰۴/۱۱/۰۶ باشد.");
  assert.strictEqual(await cleanSig(sig({ managerNid: "123" })), "کد ملی مدیر باید ۱۰ رقم باشد.");
  assert.strictEqual(await cleanSig(sig({ teacherNid: "123" })), "کد ملی نمایندهٔ معلمان باید ۱۰ رقم باشد.");
  assert.strictEqual(await cleanSig(sig({ parentsNid: "123" })), "کد ملی نمایندهٔ انجمن اولیاء باید ۱۰ رقم باشد.");
  assert.strictEqual(await cleanSig(sig({ bankName: "" })), "نام بانک را وارد کنید.");
  assert.strictEqual(await cleanSig(sig({ managerName: "" })), "نام مدیر را وارد کنید.");
  assert.strictEqual(await cleanSig(sig({ teacherName: "" })), "نمایندهٔ معلمان را وارد کنید.");
  assert.strictEqual(await cleanSig(sig({ parentsName: "" })), "نمایندهٔ انجمن اولیاء را وارد کنید.");
  assert.strictEqual(await cleanSig(sig({ account: "123" })), "شمارهٔ حساب باید دقیقاً ۱۳ رقم باشد.");

  H.setPool(sigPool({ school: null }));
  assert.strictEqual(await cleanSig(sig()), "آموزشگاه پیدا نشد.");
};

exports["تغییر امضاء v۱۵۴/۱۵۵: کد ملی ۸ و ۹ رقمی کامل می‌شود؛ رقم کنترل نادرست مانع ثبت نیست"] = async () => {
  H.setPool(sigPool());
  const o = await cleanSig(sig({ managerNid: "12345678", teacherNid: "123456789", parentsNid: "0012345678" }));
  assert.strictEqual(typeof o, "object");
  assert.strictEqual(o.manager_nid, "0012345678");
  assert.strictEqual(o.teacher_nid, "0123456789");
  // «0012345678» ده رقم است ولی رقم کنترلش درست نیست؛ سرور فقط طول را می‌سنجد و هشدار در کلاینت است
  assert.strictEqual(o.parents_nid, "0012345678");
};

exports["تغییر امضاء: شمارهٔ ثبت ثبت‌شده حفظ می‌شود و دوباره از MAX خوانده نمی‌شود"] = async () => {
  H.setPool({
    query: async (sql) => {
      if (/FROM schools WHERE id/.test(sql)) return [[{ id: 1, account: "1234567890123" }]];
      throw new Error("برای ردیف موجود نباید MAX(reg_no) پرسیده شود");
    },
  });
  const o = await cleanSig(sig({ regNo: "" }), { reg_no: "7" });
  assert.strictEqual(o.reg_no, "", "خالی می‌ماند تا مسیر ویرایش، شمارهٔ قبلی را نگه دارد");
};

exports["اسکیما: ستون‌های کد ملی در schema.sql و ساخت خودکار هنگام راه‌اندازی یکی هستند"] = () => {
  const schema = read("schema.sql");
  const ensure = read("server/ensureTables.js");
  const block = (src, name) => {
    const i = src.indexOf(`CREATE TABLE IF NOT EXISTS ${name} (`);
    assert.ok(i >= 0, `جدول ${name} پیدا نشد`);
    const j = src.indexOf("ENGINE=InnoDB", i);
    assert.ok(j > i, `پایان تعریف ${name} پیدا نشد`);
    return src.slice(i, j);
  };
  const nidCols = (src, name, cols) => {
    const b = block(src, name);
    for (const c of cols) assert.ok(b.includes(`${c} VARCHAR(10) NOT NULL DEFAULT ''`), `${name}.${c} با نوع/پیش‌فرض درست نیست`);
  };

  nidCols(schema, "schools", ["manager_nid"]);
  nidCols(schema, "school_sig_changes", ["manager_nid", "teacher_nid", "parents_nid"]);
  nidCols(ensure, "schools", ["manager_nid"]);
  nidCols(ensure, "school_sig_changes", ["manager_nid", "teacher_nid", "parents_nid"]);

  // نصب‌های قدیمی: ستون‌ها با بررسی وجود ساخته می‌شوند (نه بی‌محافظ)
  for (const [t, c] of [["schools", "manager_nid"], ["school_sig_changes", "manager_nid"], ["school_sig_changes", "teacher_nid"], ["school_sig_changes", "parents_nid"]]) {
    assert.ok(ensure.includes(`hasColumn(pool, "${t}", "${c}")`), `گام سازگاری ${t}.${c} نیست`);
  }
};

exports["کلاینت v۱۵۶: رقم کنترل کد ملی — تابع واقعی، هشدار نرم با تأیید نه خطای سخت"] = () => {
  const src = read("client/js/modules/schools.js");
  const i = src.indexOf("const scNidOk=");
  const j = src.indexOf("const scNidBad=", i);
  assert.ok(i > 0 && j > i, "تابع رقم کنترل کد ملی پیدا نشد");
  const nidOk = new Function(src.slice(i, j).trim().replace(/;$/, "") + "; return scNidOk;")();

  assert.strictEqual(nidOk("0012345679"), true, "کد ملی با رقم کنترل درست");
  assert.strictEqual(nidOk("0012345660"), true, "حالت باقی‌ماندهٔ کوچک‌تر از ۲");
  assert.strictEqual(nidOk("0012345678"), false, "رقم کنترل نادرست");
  assert.strictEqual(nidOk("1111111111"), false, "همهٔ رقم‌ها یکسان");
  assert.strictEqual(nidOk("012345679"), false, "۹ رقمی");

  // ذخیره با کد ملی مشکوک: تأیید کاربر، نه جلوگیری
  assert.ok(/if\(bad\.length&&!force\)\{showConfirm\(/.test(src), "کد ملی مشکوک باید با showConfirm پرسیده شود");
  assert.ok(/data-force|dataset\.force="1"/.test(src), "پس از تأیید، همان ذخیره با force انجام می‌شود");
};

exports["کلاینت v۱۵۵/۱۵۶: بانک از «تعریف بانک»، خروجی اکسل با سه کد ملی، و عرض کامل صفحهٔ دسته‌چک"] = () => {
  const schools = read("client/js/modules/schools.js");
  assert.ok(/async function scBankInit\(\)/.test(schools) && /cqBanks\(\)/.test(schools), "نام بانک از فهرست بانک‌ها خوانده می‌شود");
  assert.ok(/\/api\/banks\/\$\{o\.dataset\.id\}\/branches/.test(schools), "شعبه‌های همان بانک پیشنهاد می‌شوند");
  for (const c of ["managerNid", "teacherNid", "parentsNid"]) {
    assert.ok(new RegExp(`\\["${c}","[^"]+",1\\]`).test(schools), `ستون ${c} در خروجی اکسل سوابق نیست`);
  }
  assert.ok(/کد ملی امضاکنندگان|کد ملی مدیر/.test(schools));

  const html = read("client/payslip-online.html");
  assert.ok(/\.cq-wrap\{max-width:none\}/.test(html), "v156: عرض صفحهٔ دسته‌چک دیگر محدود به ۹۸۰px نیست");
  assert.ok(/cq-wrap/.test(read("client/js/ui/nav.js")), "v156: موتور چیدمان صفحه، کارت‌های داخل .cq-wrap را می‌بیند");
};
