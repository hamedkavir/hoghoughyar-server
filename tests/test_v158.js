"use strict";
// v158: پیشنهادهای «چیدمان آزاد» + شعبهٔ آموزشگاه‌ها + دیده‌شدن کنترل‌ها در حالت تیره
//   • سبک‌های نام‌دار ظاهر (formStyles در form_settings) با پاک‌سازی سمت سرور
//   • خطوط راهنمای قابل‌کشیدن (root.guides در چیدمان هر فرم)
//   • پیش‌نمایش دو صفحه‌ای، گروه نام‌دار با قفل/پنهان‌کردن کل گروه، جست‌وجو و جایگزینی متن
//   • «تغییر امضاء» آموزشگاه‌ها: جست‌وجوی شعبه و کد شعبه (branch_code)
// همه‌چیز ایستا و با pool ساختگی سنجیده می‌شود؛ فقط Chromium آزمون مرورگری را اجرا می‌کند.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const H = require("./helpers");

const formSettings = H.load("routes/formSettings");
const { cleanFormLayout, cleanFormStyles } = formSettings;
const schools = H.load("routes/schools");
const { cleanSig } = schools;
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const lay = (v, f = "goods") => cleanFormLayout({ [f]: v })[f];

exports["v158/سبک نام‌دار: نام یکتا، ظاهر معتبر، سقف ۴۰ و پیش‌فرض خالی"] = () => {
  assert.deepStrictEqual(require("../server/routes/formDefaults").FS_DEFAULTS.formStyles, [], "formStyles باید در پیش‌فرض‌ها آرایهٔ خالی باشد");
  assert.deepStrictEqual(cleanFormStyles(undefined), []);
  assert.deepStrictEqual(cleanFormStyles({}), []);
  assert.deepStrictEqual(cleanFormStyles([null, 5, "x"]), [], "ردیف نامعتبر ذخیره نمی‌شود");

  const out = cleanFormStyles([
    { name: "عنوان کادر آبی", st: { bc: "#1e5a7a", bw: 2, fs: 14 } },
    { name: "عنوان کادر آبی", st: { fs: 20 } },
    { name: "", st: { fs: 12 } },
    { name: "بدون ظاهر", st: {} },
    { name: "قلم نامعتبر", st: { fs: 41, ta: "up" } },
  ]);
  assert.deepStrictEqual(out, [{ name: "عنوان کادر آبی", st: { bc: "#1e5a7a", bw: 2, fs: 14 } }], "نام تکراری/خالی و ظاهر خالی حذف می‌شوند");
  assert.strictEqual(cleanFormStyles([{ name: "ن".repeat(60), st: { fs: 12 } }])[0].name.length, 40, "نام حداکثر ۴۰ نویسه");

  const many = Array.from({ length: 45 }, (_, i) => ({ name: "s" + i, st: { fs: 12 } }));
  assert.strictEqual(cleanFormStyles(many).length, 40, "حداکثر ۴۰ سبک نام‌دار");
};

exports["v158/خطوط راهنما: فقط افقی/عمودی، موقعیت ۰…۱۲۰۰ میلی‌متر، یک رقم اعشار، سقف ۴۰"] = () => {
  const g = lay({
    root: {
      guides: [
        { o: "h", p: 12.34 }, { o: "v", p: 0 }, { o: "x", p: 55 },
        { o: "h", p: -1 }, { o: "v", p: 1200 }, { o: "h", p: 1200.1 },
        { o: "h", p: "40" }, { o: "v", p: "abc" }, null, 7, "x",
      ],
    },
  }).root.guides;
  assert.deepStrictEqual(g, [{ o: "h", p: 12.3 }, { o: "v", p: 0 }, { o: "h", p: 55 }, { o: "v", p: 1200 }, { o: "h", p: 40 }],
    "جهت ناشناخته ← افقی، موقعیت بیرون از بازه/نامعتبر حذف، یک رقم اعشار");

  const many = lay({ root: { guides: Array.from({ length: 45 }, (_, i) => ({ o: i % 2 ? "v" : "h", p: i })) } }).root.guides;
  assert.strictEqual(many.length, 40, "سقف ۴۰ خط راهنما برای هر فرم");

  // چیدمان قدیمی بدون guides معتبر می‌ماند
  assert.deepStrictEqual(lay({ root: { guides: "x" } }).root.guides, []);
  assert.deepStrictEqual(lay({}).root.guides, []);
};

exports["v158/تغییر امضاء: کد شعبه در سرور، اسکیما و گام سازگاری نصب‌های قدیمی"] = () => {
  const pool = {
    query: async (sql) => {
      if (/FROM schools WHERE id/.test(sql)) return [[{ id: 1, account: "1234567890123" }]];
      throw new Error("پرسش نامنتظره: " + sql);
    },
  };
  H.setPool(pool);
  const sig = (over = {}) => ({
    schoolId: 1, regNo: "5", letterNo: "1", reqDate: "1404/11/06", bankCode: "017", bankName: "بانک ملی",
    branch: "شعبهٔ مرکزی", branchCode: "۲۰۱", account: "1234567890123", managerCode: "1", managerName: "مدیر",
    teacherCode: "2", teacherName: "نمایندهٔ معلمان", parentsName: "نمایندهٔ انجمن اولیاء", ...over,
  });
  return (async () => {
    const o = await cleanSig(sig());
    assert.strictEqual(typeof o, "object");
    assert.strictEqual(o.branch_code, "201", "کد شعبه با ارقام لاتین ذخیره می‌شود");

    const o2 = await cleanSig(sig({ branchCode: "۱۲۳۴۵۶۷۸۹۰۱۲" }));
    assert.strictEqual(o2.branch_code, "1234567890", "کد شعبه حداکثر ۱۰ رقم");

    const o3 = await cleanSig(sig({ branchCode: "" }));
    assert.strictEqual(o3.branch_code, "", "کد شعبه اختیاری است");

    // ستون در اسکیما و ساخت خودکار هنگام راه‌اندازی + گام سازگاری
    const schema = read("schema.sql");
    const ensure = read("server/ensureTables.js");
    const i = schema.indexOf("CREATE TABLE IF NOT EXISTS school_sig_changes (");
    const block = schema.slice(i, schema.indexOf("ENGINE=InnoDB", i));
    assert.ok(block.includes("branch_code VARCHAR(10) NOT NULL DEFAULT ''"), "ستون branch_code در schema.sql نیست");
    assert.ok(/CREATE TABLE IF NOT EXISTS school_sig_changes \([\s\S]*?branch_code VARCHAR\(10\) NOT NULL DEFAULT ''/.test(ensure), "ستون branch_code در DDL هنگام راه‌اندازی نیست");
    assert.ok(ensure.includes('hasColumn(pool, "school_sig_changes", "branch_code")'), "گام سازگاری branch_code برای نصب‌های قدیمی نیست");
  })();
};

exports["v158/کلاینت — مدارس: جست‌وجوی شعبه و کد شعبه در فرم و ستون‌های خروجی"] = () => {
  const src = read("client/js/modules/schools.js");
  assert.ok(/id="sg-branchQ"/.test(src), "فیلد «جست‌وجوی شعبه» در فرم تغییر امضاء نیست");
  assert.ok(/id="sg-branchCode"/.test(src), "فیلد «کد شعبه» در فرم تغییر امضاء نیست");
  assert.ok(/function scBranchPick\(/.test(src), "تابع scBranchPick (پر کردن کد و نام شعبه) نیست");
  assert.ok(/app\.sc\.branches=list/.test(src), "فهرست شعبه‌ها برای انتخاب نگه داشته نمی‌شود");
  assert.ok(/"branchCode","کد شعبه",1/.test(src), "کد شعبه در خروجی اکسل سوابق نیست");
  assert.ok(/x\.branchCode\?" \("\+faId/.test(src), "شعبه در جدول با کد نمایش داده نمی‌شود");
  assert.ok(/branchCode/.test(src) && /sg-branchCode/.test(src));
};

exports["v158/کلاینت — ویرایشگر: سبک نام‌دار، گروه، جست‌وجو/جایگزینی، راهنما، پیش‌نمایش دو صفحه‌ای"] = () => {
  const d = read("client/js/print/form-designer.js");
  for (const fn of ["lyStylesUI", "lyStyleAction", "lyGroupLockUI", "lyGroupAction", "lyFindUI", "lyFindAction", "lyGuidesUI", "lyGuideAction", "lyGuidesDrawUser", "lyGuides"]) {
    assert.ok(new RegExp("function " + fn + "\\(").test(d), `تابع ${fn} در طراح فرم نیست`);
  }
  assert.ok(/data-ly="sty-save"/.test(d) && /data-ly="sty-apply"/.test(d) && /data-ly="sty-all"/.test(d), "دکمه‌های ذخیره/اعمال سبک (و اعمال روی همهٔ فرم‌ها) نیست");
  assert.ok(/formStyles:list/.test(d), "سبک‌ها روی سرور ذخیره نمی‌شوند");
  assert.ok(/data-ly="grp-lock"/.test(d) && /data-ly="grp-hide"/.test(d), "قفل و پنهان‌کردن کل گروه نیست");
  assert.ok(/data-ly="fnd-all"/.test(d) && /data-ly="fnd-this"/.test(d), "جست‌وجو و جایگزینی متن نیست");
  assert.ok(/formTexts:ft,formLayout:lay/.test(d), "جایگزینی متن روی سرور ذخیره نمی‌شود");
  assert.ok(/data-ly="gd-add-h"/.test(d) && /data-ly="gd-save"/.test(d), "افزودن/ذخیرهٔ خط راهنما نیست");
  assert.ok(/L\.root\.guides=lyGuides\(\)/.test(d), "خطوط راهنما در چیدمان ذخیره نمی‌شوند");
  assert.ok(/ly\.glines=\(\(L\.root&&L\.root\.guides\)\|\|\[\]\)/.test(d), "خطوط راهنما هنگام بارگذاری چیدمان خوانده نمی‌شوند");
  assert.ok(/lyGuidesDrawUser\(\);   \/\/ v158/.test(d) || /lyGuidesDrawUser\(\)/.test(d), "خطوط راهنما روی صفحه کشیده نمی‌شوند");
  // هدف چسبیدن هنگام کشیدن: خطوط راهنمای دستی هم در lyGuideTargets هستند
  const i = d.indexOf("function lyGuideTargets("), j = d.indexOf("function lyGuideSnap(");
  assert.ok(i > 0 && j > i, "lyGuideTargets پیدا نشد");
  assert.ok(/lyGuides\(\)\.forEach/.test(d.slice(i, j)), "خطوط راهنمای دستی هدف چسبیدن نیستند");
  // پیش‌نمایش دو صفحه‌ای
  assert.ok(/data-lypchk="cmp"/.test(d), "گزینهٔ «مقایسهٔ دو صفحه» در پیش‌نمایش نیست");
  assert.ok(/page\.dataset\.lyp2="1"/.test(d), "صفحهٔ دوم کنار صفحهٔ اول ساخته نمی‌شود");
};

exports["v158/CSS: کنترل‌های ویرایش فیلد در کارت بریده نمی‌شوند و در حالت تیره خوانا هستند"] = () => {
  const html = read("client/payslip-online.html");
  assert.ok(/\.wklEdit \.card\{overflow:visible\}/.test(html), "کارت در حالت ویرایش کنترل بالای فیلد را می‌برد");
  assert.ok(/\.wklEdit \[data-wkl-fk\]\{position:relative/.test(html), "همهٔ فیلدها (نه فقط فرزند مستقیم .fgrid) کنترل نمی‌گیرند");
  assert.ok(/#lyGLineBox/.test(html), "لایهٔ خطوط راهنما در CSS نیست");
  const theme = read("client/css/theme.css");
  assert.ok(/html\.ui-dark \.wkl-fctl i\{color:var\(--ink\)\}/.test(theme), "دکمه‌های ویرایش فیلد در حالت تیره خوانا نیستند");
  assert.ok(/html\.ui-dark \.wkl-ctl i[,{][^}]*color:var\(--ink\)/.test(theme), "دکمه‌های ویرایش کارت/ستون در حالت تیره خوانا نیستند");
  assert.ok(/html\.ui-dark \.wkl-fctl\{background:var\(--card\)/.test(theme), "پس‌زمینهٔ نوار کنترل فیلد در تیره با تم هم‌خوان نیست");
};
