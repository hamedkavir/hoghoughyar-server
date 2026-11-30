"use strict";
// آزمون نسخه‌های ۱۴۷ تا ۱۵۶ (بند ۶۶ PLAN.md): چیدمان آزاد فرم‌های چاپی، امضاهای ستون‌پذیر و نسخه‌های چیدمان.
// پیش از این، تغییرات v147…v156 فقط با آزمون مرورگری (tests/designer_browser.py) بررسی می‌شد و هیچ آزمون
// خودکارِ node نداشتند. این فایل همان رفتار را روی «کد واقعی» می‌سنجد:
//   - توابع پاک‌سازیِ صادرشده از server/routes/formSettings.js (cleanFormLayout، cleanLayoutPresets، pushLayoutHistory)
//   - هندلرهای واقعی همان روتر با pool ساختگی (GET / و GET /layout-history/:form)
//   - چند نشانهٔ ایستا در طراح فرم کلاینت برای امکاناتی که فقط در مرورگر دیده می‌شوند
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const H = require("./helpers");

const formSettings = H.load("routes/formSettings");
const { cleanFormLayout, cleanLayoutPresets, pushLayoutHistory } = formSettings;
const clientSrc = (rel) => fs.readFileSync(path.join(__dirname, "..", "client", "js", rel), "utf8");
// چیدمان یک فرم مشخص (پیش‌فرض: goods که در TEXT_FORMS است)
const lay = (v, f = "goods") => cleanFormLayout({ [f]: v })[f];
const IMG = "data:image/png;base64,iVBORw0KGgo=";

exports["چیدمان: فرم ناشناخته دور ریخته می‌شود و ساختار پیش‌فرض کامل است"] = () => {
  assert.deepStrictEqual(cleanFormLayout({ notAForm: { root: { order: ["a"] } } }), {}, "فرم بیرون از TEXT_FORMS نباید ذخیره شود");
  assert.deepStrictEqual(Object.keys(cleanFormLayout({ goods: {}, bad: {} })).sort(), ["goods"]);
  // مقدار غیرشیء برای فرم معتبر ← نادیده
  assert.deepStrictEqual(cleanFormLayout({ goods: "x" }), {});

  const L = lay({});
  assert.deepStrictEqual(L.root, { order: [], hide: [], zoom: {}, guides: [] });   // v158: خطوط راهنمای دستی هم در root است
  assert.deepStrictEqual(L.grids, {});
  assert.deepStrictEqual(L.fspan, {});
  assert.deepStrictEqual(L.fhide, []);
  assert.deepStrictEqual(L.style, {});
  assert.deepStrictEqual(L.groups, []);
  assert.deepStrictEqual(L.custom, []);
  assert.deepStrictEqual(L.cols, {});
  assert.deepStrictEqual(L.labels, {});
  assert.deepStrictEqual(L.out, []);
  assert.deepStrictEqual(L.korder, {});
  // شناسهٔ تکراری یک بار، شناسهٔ خالی حذف
  assert.deepStrictEqual(lay({ root: { order: ["a", "a", "", "b"] } }).root.order, ["a", "b"]);
};

exports["v146/۱۵۵: اجزای سربرگ و امضا شناسه دارند (out) و ترتیب اجزای داخل کادرها نگه داشته می‌شود (korder)"] = () => {
  const L = lay({
    root: { order: ["h:logo", "h:line"], hide: ["h:line2"] },
    out: ["c1", "c2", "c1", ""],
    korder: { box1: ["c2", "c1"], "": ["x"], box2: [] },
  });
  assert.deepStrictEqual(L.root.order, ["h:logo", "h:line"], "شناسهٔ اجزای سربرگ باید مجاز باشد");
  assert.deepStrictEqual(L.root.hide, ["h:line2"]);
  assert.deepStrictEqual(L.out, ["c1", "c2"], "v146: اجزای بیرون‌آمده از کادر، یکتا و بدون شناسهٔ خالی");
  assert.deepStrictEqual(L.korder, { box1: ["c2", "c1"] }, "v146: کادر بدون شناسه یا با فهرست خالی ذخیره نمی‌شود");
};

exports["v149/۱۵۲/۱۵۳: بازهٔ دقیق ویژگی ظاهر المان (اندازهٔ قلم، ضخامت خط، رنگ، گروه، کوچک‌شدن خودکار)"] = () => {
  const st = lay({
    style: {
      a: { fs: 40, bw: 8, bc: "#A1B2C3", ag: "g1", af: 1, ta: "center" },
      b: { fs: 41 },
      c: { fs: 4 },
      d: { fs: 12.34 },
      e: { bc: "#abc", ag: "G-1" },
      f: { x: -100, y: 700, rot: -180, z: 99, op: 5 },
      g: { ta: "up", ff: "vazir", of: "cover", bs: "dashed", tl: "solid", fw: "b", ar: "k", lh: 4 },
    },
  }).style;

  assert.deepStrictEqual(st.a, { fs: 40, bw: 8, bc: "#A1B2C3", ag: "g1", af: 1, ta: "center" }, "حداکثر‌های مجاز باید بمانند");
  assert.strictEqual(st.b, undefined, "fs=41 بیرون از بازهٔ ۵…۴۰ است");
  assert.strictEqual(st.c, undefined, "fs=4 بیرون از بازهٔ ۵…۴۰ است");
  assert.deepStrictEqual(st.d, { fs: 12.3 }, "اعشار با یک رقم گرد می‌شود");
  assert.strictEqual(st.e, undefined, "رنگ کوتاه (#abc) و شناسهٔ گروه نامعتبر ذخیره نمی‌شوند");
  assert.deepStrictEqual(st.f, { x: -100, y: 700, rot: -180, z: 99, op: 5 }, "موقعیت منفی و چرخش ۱۸۰ درجه مجاز است");
  assert.deepStrictEqual(st.g, { lh: 4, ar: "k", ff: "vazir", of: "cover", bs: "dashed", fw: "b", tl: "solid" }, "مقادیر مجاز فهرستی نگه داشته می‌شوند و مقدار ناشناخته (ta=up) نه");
  assert.ok(!("bb" in st.a), "کلید ناشناخته نباید ذخیره شود");
};

exports["v147/۱۴۸: خانهٔ امضای چندستونه — grids/cols/fspan با سقف ۶ ستون"] = () => {
  const L = lay({
    grids: { g900: ["s1", "s2"], g1000: ["s3"], x1: ["s4"], g5: ["s5"] },
    cols: { g900: 6, g1000: 7, bad: 2 },
    fspan: { s1: 3, s2: 7, s3: 0 },
  });
  assert.deepStrictEqual(L.grids, { g900: ["s1", "s2"], g5: ["s5"] }, "شناسهٔ شبکه فقط «g» + حداکثر ۳ رقم (g1000 و x1 رد می‌شوند)");
  assert.deepStrictEqual(L.cols, { g900: 6 }, "تعداد ستون‌های ردیف ۱…۶ است و کلید باید شناسهٔ شبکه باشد");
  assert.deepStrictEqual(L.fspan, { s1: 3 }, "عرض خانه ۱…۶ ستون است");
};

exports["v155: بلوک جدول و بلوک‌های آزاد — نوع مجاز، سقف ۱۲، تصویر فقط data-url و حداکثر ۵"] = () => {
  const blocks = lay({
    custom: [
      { id: "cx1", kind: "table", text: "ردیف|شرح" },
      { id: "cx2", kind: "zzz", text: "سلام" },
      { id: "bad", kind: "text", text: "x" },
      { id: "cx3", kind: "line", text: "نادیده" },
      { id: "cx4", kind: "text", text: "x".repeat(2000) },
    ],
  }).custom;
  assert.strictEqual(blocks.length, 4, "بلوک با شناسهٔ نامعتبر ذخیره نمی‌شود");
  const byId = Object.fromEntries(blocks.map((b) => [b.id, b]));
  assert.deepStrictEqual(byId.cx1, { id: "cx1", text: "ردیف|شرح", kind: "table" }, "v155: نوع «table» مجاز است و متنش می‌ماند");
  assert.strictEqual(byId.cx2.kind, "text", "نوع ناشناخته به متن تبدیل می‌شود");
  assert.strictEqual(byId.cx2.text, "سلام");
  assert.deepStrictEqual(byId.cx3, { id: "cx3", text: "", kind: "line" }, "بلوک خط متنی ندارد");
  assert.strictEqual(byId.cx4.text.length, 1500, "متن بلوک حداکثر ۱۵۰۰ نویسه");

  const many = Array.from({ length: 13 }, (_, i) => ({ id: "cx" + (i + 1), kind: "text", text: "b" + i }));
  assert.strictEqual(lay({ custom: many }).custom.length, 12, "سقف ۱۲ بلوک آزاد برای هر فرم");

  const imgs = lay({ custom: [1, 2, 3, 4, 5, 6].map((i) => ({ id: "cx" + i, kind: "img", src: IMG })) }).custom;
  assert.strictEqual(imgs.length, 5, "حداکثر ۵ تصویر در هر فرم");
  assert.ok(imgs.every((b) => b.kind === "img" && b.text === "" && b.src === IMG), "data-url تصویر نگه داشته می‌شود");
  const bad = lay({ custom: [{ id: "cx1", kind: "img", src: "https://example.com/a.png" }, { id: "cx2", kind: "img", src: "data:text/html;base64,AAAA" }] }).custom;
  assert.deepStrictEqual(bad, [], "تصویر فقط data:image/png|jpeg با base64");
};

exports["v151/۱۵۵: چیدمان‌های آماده — حداکثر ۸، نام یکتا، چیدمان با همان پاک‌سازی، بانک اختیاری"] = () => {
  const presets = (v) => cleanLayoutPresets({ lifeA: v }).lifeA || [];
  const mk = (name, extra = {}) => ({ name, layout: { root: { order: ["a"] } }, ...extra });

  assert.strictEqual(presets(Array.from({ length: 9 }, (_, i) => mk("p" + i))).length, 8, "حداکثر ۸ چیدمان نام‌دار برای هر فرم");
  assert.strictEqual(presets([mk("a"), mk("a")]).length, 1, "نام تکراری یک بار ذخیره می‌شود");
  assert.strictEqual(presets([{ name: "x" }]).length, 0, "چیدمان آماده باید layout داشته باشد");
  assert.strictEqual(presets([{ layout: { root: {} } }]).length, 0, "چیدمان آماده باید نام داشته باشد");
  assert.strictEqual(presets([mk("ن".repeat(60))])[0].name.length, 40, "نام حداکثر ۴۰ نویسه");

  const withBank = presets([mk("b", { bank: "بانک ملی" })])[0];
  assert.strictEqual(withBank.bank, "بانک ملی", "v155/156: بانک چیدمان ذخیره می‌شود");
  assert.ok(!("bank" in presets([mk("c")])[0]), "بدون بانک، کلیدی ساخته نمی‌شود");
  assert.deepStrictEqual(presets([{ name: "d", layout: { style: { a: { fs: 41 } } } }])[0].layout.style, {}, "چیدمان آماده هم با cleanFormLayout پاک‌سازی می‌شود");
};

exports["v153: تاریخچهٔ چیدمان — نسخهٔ قبلی، جدیدترین اول، بدون تکرار، حداکثر ۱۰"] = () => {
  const oldL = { goods: { root: { order: ["a"] } } };
  const newL = { goods: { root: { order: ["b"] } } };

  let h = pushLayoutHistory(oldL, newL, {}, 1000);
  assert.strictEqual(h.goods.length, 1);
  assert.deepStrictEqual(h.goods[0].layout.root.order, ["a"], "چیدمان قبلی ذخیره می‌شود");
  assert.strictEqual(h.goods[0].t, 1000);

  h = pushLayoutHistory(oldL, newL, h, 2000);
  assert.strictEqual(h.goods.length, 1, "همان نسخه دوباره اضافه نمی‌شود");

  assert.deepStrictEqual(pushLayoutHistory(oldL, oldL, {}, 3000), {}, "بدون تغییر، تاریخی ساخته نمی‌شود");

  const hist = { goods: Array.from({ length: 10 }, (_, i) => ({ t: i, layout: { root: { order: ["v" + i] } } })) };
  const capped = pushLayoutHistory(oldL, newL, hist, 50);
  assert.strictEqual(capped.goods.length, 10, "نگهداری حداکثر ۱۰ نسخه");
  assert.deepStrictEqual(capped.goods[0].layout.root.order, ["a"], "جدیدترین نسخه ابتدای فهرست است");

  assert.strictEqual(pushLayoutHistory(oldL, {}, {}, 4000).goods.length, 1, "پاک‌شدن چیدمان فرم هم نسخهٔ قبلی را نگه می‌دارد");
};

exports["روتر: تاریخچه در پاسخ تنظیمات نمی‌آید و مسیر layout-history فرم را اعتبارسنجی می‌کند"] = async () => {
  const data = { orgName: "سازمان آزمون", formLayoutHistory: { goods: [{ t: 1, layout: { root: { order: [] } } }] } };
  H.setPool({ query: async () => [[{ data }]] });

  const getOut = await H.run(formSettings.handlers["GET /"], {});
  assert.strictEqual(getOut.status, 200);
  assert.ok(!("formLayoutHistory" in getOut.body), "v153: تاریخچهٔ سنگین نباید در پاسخ عادی تنظیمات بیاید");
  assert.strictEqual(getOut.body.orgName, "سازمان آزمون");
  assert.ok(Object.prototype.hasOwnProperty.call(getOut.body, "loanWaitMonths"), "پیش‌فرض‌های FS_DEFAULTS باید برگردند");
  assert.ok(getOut.body.keyCodes && typeof getOut.body.keyCodes === "object");

  const badOut = await H.run(formSettings.handlers["GET /layout-history/:form"], { params: { form: "not-a-form" } });
  assert.strictEqual(badOut.status, 400);
  assert.strictEqual(badOut.body.error, "invalid_input");
  assert.strictEqual(badOut.body.message, "فرم نامعتبر است.");

  const okOut = await H.run(formSettings.handlers["GET /layout-history/:form"], { params: { form: "goods" } });
  assert.strictEqual(okOut.status, 200);
  assert.deepStrictEqual(okOut.body, data.formLayoutHistory.goods);
};

exports["طراح فرم کلاینت: امکانات v149…v156 در کد واقعی وجود دارند"] = () => {
  const designer = clientSrc("print/form-designer.js");
  assert.ok(/d-hline/.test(designer), "v149: خطوط زیر سربرگ المان انتخاب‌شدنی‌اند");
  assert.ok(/lyPresetsUI/.test(designer) && /arr\.length<8/.test(designer), "v151: چیدمان‌های آماده (سقف ۸) در رابط");
  assert.ok(/\/api\/form-settings\/layout-history\//.test(designer), "v153: خواندن نسخه‌های قبلی چیدمان");
  assert.ok(/kind==="table"/.test(designer), "v155: بلوک جدول در ویرایشگر");
  assert.ok(/p\.bank&&p\.bank===app\.docBank/.test(designer), "v156: چیدمان مخصوص بانک نامهٔ تغییر امضاء");

  const schools = clientSrc("modules/schools.js");
  assert.ok(/<th>کد ملی<\/th>/.test(schools), "v155: ستون کد ملی در نامهٔ چاپی تغییر امضاء");
};
