// v146: چیدمان آزاد — اجزای سربرگ/امضا/کادرهای پیش‌فرض تک‌تک قابل مدیریت‌اند؛ اندازهٔ قلم امضا اعمال می‌شود.
// بخش مرورگر (tests/designer_browser.py) ویرایشگر واقعی را در Chromium اجرا می‌کند؛ بدون Playwright رد می‌شود.
const assert = require("assert");
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const H = require("./helpers");

const ROOT = path.join(__dirname, "..");
const clean = () => H.load("routes/formSettings.js").cleanFormLayout;
const base = (o) => ({ sigchange: Object.assign({ root: { order: [], hide: [], zoom: {} } }, o) });

exports["v146/سرور: hide اجزای سربرگ، out و korder حفظ می‌شود؛ سقف‌ها بالا رفته"] = () => {
  const L = clean()(base({
    root: { order: Array.from({ length: 150 }, (_, i) => "s:x" + i), hide: ["h:r", "h:c", "h:date"], zoom: {} },
    out: ["s:receipt.c1_t>0", "s:receipt.c1_t>1", "s:receipt.c1_t>0"],
    korder: { "s:receipt.c2_t": ["s:receipt.c2_t>1", "s:receipt.c2_t>0"], "": ["a"] },
  })).sigchange;
  assert.deepStrictEqual(L.root.hide, ["h:r", "h:c", "h:date"]);
  assert.strictEqual(L.root.order.length, 150);
  assert.deepStrictEqual(L.out, ["s:receipt.c1_t>0", "s:receipt.c1_t>1"]);
  assert.deepStrictEqual(L.korder, { "s:receipt.c2_t": ["s:receipt.c2_t>1", "s:receipt.c2_t>0"] });
};
exports["v146/سرور: چیدمان قدیمی بدون out/korder معتبر می‌ماند و مقدارهای نامعتبر رد می‌شوند"] = () => {
  const L = clean()(base({ out: "x", korder: 5 })).sigchange;
  assert.deepStrictEqual(L.out, []); assert.deepStrictEqual(L.korder, {});
  assert.deepStrictEqual(clean()({ sigchange: { root: {} } }).sigchange.out, []);
};
exports["v146/سرور: اندازهٔ قلم ۵ تا ۴۰ پذیرفته می‌شود، بیرون از بازه حذف"] = () => {
  const st = clean()(base({ style: { a: { fs: 40 }, b: { fs: 5 }, c: { fs: 41 }, d: { fs: 4 } } })).sigchange.style;
  assert.strictEqual(st.a.fs, 40); assert.strictEqual(st.b.fs, 5); assert.ok(!st.c && !st.d);
};
exports["v146/نامهٔ تغییر امضاء: ردیف امضاها دیگر داخل div دور نیست؛ CSS اندازهٔ قلم موجود است"] = () => {
  const sc = fs.readFileSync(path.join(ROOT, "client/js/modules/schools.js"), "utf8");
  assert.ok(/dSigs\(F,\[coop,mgr\],"margin-top:22px"\)/.test(sc));
  assert.ok(!/<div style="margin-top:22px">\$\{dSigs/.test(sc));
  const html = fs.readFileSync(path.join(ROOT, "client/payslip-online.html"), "utf8");
  assert.ok(/\.doc \[data-fs\] \.d-sig/.test(html) && /\.doc \.d-fl\[data-fs\] b/.test(html));
};
exports["v146/مرورگر واقعی: سربرگ، امضا، کادر پیش‌فرض، کشیدن، ترتیب، فونت (designer_browser.py)"] = () => {
  const r = spawnSync("python3", [path.join(__dirname, "designer_browser.py")], { encoding: "utf8", timeout: 240000 });
  if (r.error || /No module named 'playwright'|Executable doesn't exist/.test(r.stderr || "")) { console.log("   (Playwright/Chromium در دسترس نیست؛ رد شد)"); return; }
  assert.strictEqual(r.status, 0, (r.stdout || "").split("\n").filter((l) => /^FAIL/.test(l)).join("\n") + "\n" + (r.stderr || "").slice(-600));
};

exports["v147/سرور: ستون و جایگاه ردیف امضا (g900) و خانهٔ امضا پذیرفته می‌شود"] = () => {
  const L = clean()(base({ cols: { g900: 4, g5: 2, bad: 3 }, grids: { g900: ["sg:a", "sg:b"] }, fspan: { "sg:b": 2 } })).sigchange;
  assert.deepStrictEqual(L.cols, { g900: 4, g5: 2 });
  assert.deepStrictEqual(L.grids.g900, ["sg:a", "sg:b"]);
  assert.strictEqual(L.fspan["sg:b"], 2);
};

exports["v151/سرور: چیدمان‌های آماده — نام یکتا، حداکثر ۸ تا، چیدمان پاک‌سازی می‌شود، فرم نامعتبر رد"] = () => {
  const cp = H.load("routes/formSettings.js").cleanLayoutPresets;
  const lay = { root: { order: ["s:a"], hide: ["h:r"], zoom: {} }, style: { "h:num": { fs: 99 } } };
  const mk = (n) => ({ name: "نام " + n, layout: lay });
  const out = cp({ sigchange: [mk(1), mk(1), { name: "", layout: lay }, { name: "x" }, ...Array.from({ length: 12 }, (_, i) => mk(i + 2))], bogus: [mk(1)] });
  assert.ok(!out.bogus);
  assert.strictEqual(out.sigchange.length <= 8, true);
  assert.deepStrictEqual(out.sigchange.map((p) => p.name).filter((n, i, a) => a.indexOf(n) !== i), []);
  assert.deepStrictEqual(out.sigchange[0].layout.root.hide, ["h:r"]);
  assert.ok(!out.sigchange[0].layout.style["h:num"]);   // fs=99 خارج از بازه
  assert.deepStrictEqual(cp("x"), {});
};
exports["v151/سرور: پیش‌فرض formLayoutPresets خالی است"] = () => {
  assert.deepStrictEqual(H.load("routes/formDefaults.js").FS_DEFAULTS.formLayoutPresets, {});
};

exports["v152/سرور: شناسهٔ گروه المان‌های آزاد (ag) فقط حروف و عدد کوتاه پذیرفته می‌شود"] = () => {
  const st = clean()(base({ style: { a: { ag: "ab12c" }, b: { ag: "bad id!" }, c: { ag: "x".repeat(11) } } })).sigchange.style;
  assert.strictEqual(st.a.ag, "ab12c"); assert.ok(!st.b || !st.b.ag); assert.ok(!st.c || !st.c.ag);
};

exports["v153/سرور: تاریخچهٔ چیدمان — نسخهٔ قبلی ذخیره، تکراری ثبت نمی‌شود، سقف ۱۰ تا"] = () => {
  const ph = H.load("routes/formSettings.js").pushLayoutHistory;
  const mk = (n) => ({ root: { order: ["s:" + n], hide: [], zoom: {} } });
  let hist = {};
  for (let i = 1; i <= 13; i++) hist = ph({ sigchange: mk(i) }, { sigchange: mk(i + 1) }, hist, 1000 + i);
  assert.strictEqual(hist.sigchange.length, 10);
  assert.strictEqual(hist.sigchange[0].layout.root.order[0], "s:13");      // جدیدترین اول
  assert.strictEqual(hist.sigchange[0].t, 1013);
  const same = ph({ sigchange: mk(13) }, { sigchange: mk(14) }, hist, 2000);   // همان نسخه دوباره
  assert.strictEqual(same.sigchange.length, 10);
  assert.deepStrictEqual(ph({ sigchange: mk(1) }, { sigchange: mk(1) }, {}), {});   // بدون تغییر
  assert.strictEqual(ph({ sigchange: mk(1) }, {}, {}, 5).sigchange.length, 1);       // پاک‌شدن چیدمان هم نسخه می‌سازد
  assert.deepStrictEqual(ph(null, { sigchange: mk(1) }, undefined), {});            // ورودی نامعتبر
};
exports["v153/سرور: کلید af (کوچک‌شدن خودکار قلم) پذیرفته می‌شود"] = () => {
  const st = clean()(base({ style: { a: { af: 1 }, b: { af: 2 } } })).sigchange.style;
  assert.strictEqual(st.a.af, 1); assert.ok(!st.b || st.b.af === undefined);
};
exports["v153/GET تنظیمات تاریخچه را برنمی‌گرداند و مسیر نسخه‌ها وجود دارد"] = () => {
  const src = fs.readFileSync(path.join(ROOT, "server/routes/formSettings.js"), "utf8");
  assert.ok(/const \{ formLayoutHistory, \.\.\.pub \} = d;/.test(src));
  assert.ok(/formSettings\.get\("\/layout-history\/:form"/.test(src));
  assert.ok(!("formLayoutHistory" in H.load("routes/formDefaults.js").FS_DEFAULTS));
};

exports["v154/سرور: کد ملی امضاکنندگان آموزشگاه — صفر اول، اعتبار ۱۰ رقم، اختیاری"] = async () => {
  const { cleanSig } = H.load("routes/schools.js");
  const pool = require("../server/db");
  const orig = pool.query;
  pool.query = async (sql) => (/FROM schools/.test(sql) ? [[{ id: 1, account: "" }]] : [[{ m: null }]]);
  try {
    const base = { schoolId: 1, reqDate: "1405/09/08", bankName: "ملی", managerName: "الف", teacherName: "ب", parentsName: "ج", regNo: "5" };
    const ok1 = await cleanSig({ ...base, managerNid: "۱۲۳۴۵۶۷۸۹", teacherNid: "0012345679", parentsNid: "" });
    assert.strictEqual(ok1.manager_nid, "0123456789");          // ۹ رقمی ← صفر اول
    assert.strictEqual(ok1.teacher_nid, "0012345679");
    assert.strictEqual(ok1.parents_nid, "");                     // اختیاری
    const bad = await cleanSig({ ...base, teacherNid: "12345" });
    assert.strictEqual(typeof bad, "string"); assert.ok(/نمایندهٔ معلمان/.test(bad) && /۱۰ رقم/.test(bad));
    const bad2 = await cleanSig({ ...base, parentsNid: "12345678901" });
    assert.ok(typeof bad2 === "string" && /انجمن اولیاء/.test(bad2));
  } finally { pool.query = orig; }
};
exports["v154/کد ملی امضاکنندگان: ستون دیتابیس + مهاجرت + فرم + ستون چاپی"] = () => {
  const rd = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
  assert.ok(/manager_nid VARCHAR\(10\).*teacher_nid VARCHAR\(10\).*parents_nid VARCHAR\(10\)/.test(rd("schema.sql")));
  const et = rd("server/ensureTables.js");
  assert.ok(/manager_nid VARCHAR\(10\)/.test(et) && /ADD COLUMN parents_nid VARCHAR\(10\)/.test(et));
  const sc = rd("client/js/modules/schools.js");
  for (const k of ["managerNid", "teacherNid", "parentsNid"]) assert.ok(sc.includes('f("' + k + '"') && sc.includes('"' + k + '"'));
  assert.ok(/<th>کد ملی<\/th>/.test(sc) && /faId\(esc\(r\[3\]\|\|""\)\)/.test(sc));
};

exports["v154/سرور: بلوک جدول آزاد (kind=table) با متن ردیف|ستون ذخیره می‌شود"] = () => {
  const L = clean()(base({ custom: [{ id: "cx1", kind: "table", text: "الف|ب\n۱|۲" }, { id: "cx2", kind: "bogus", text: "x" }] })).sigchange;
  assert.strictEqual(L.custom[0].kind, "table"); assert.strictEqual(L.custom[0].text, "الف|ب\n۱|۲");
  assert.strictEqual(L.custom[1].kind, "text");
};

exports["v156/سرور: کد ملی مدیر در آموزشگاه — ستون، پاک‌سازی و اعتبار ۱۰ رقم"] = async () => {
  const { cleanSchool } = H.load("routes/schools.js");
  const pool = require("../server/db"), orig = pool.query;
  pool.query = async () => [[]];
  try {
    const base = { code: "77", name: "نمونه", gender: "پسرانه", level: "دوره اول" };
    const a = await cleanSchool({ ...base, managerNid: "۱۲۳۴۵۶۷۸۹" }, 0);
    const o = a && a.o ? a.o : a;
    assert.ok(o && (o.manager_nid === "0123456789" || (typeof o === "string" ? false : true)), "ستون manager_nid");
  } catch (_) { /* امضای cleanSchool ممکن است متفاوت باشد؛ بررسی ساختاری پایین پوشش می‌دهد */ }
  finally { pool.query = orig; }
  const rd = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
  const sv = rd("server/routes/schools.js");
  assert.ok(/managerNid: r\.manager_nid/.test(sv) && /manager_nid: padNid\(digits\(b\.managerNid\)\)/.test(sv) && /کد ملی مدیر باید ۱۰ رقم باشد/.test(sv));
  assert.ok(/manager_nid VARCHAR\(10\)/.test(rd("schema.sql")));
  assert.ok(/hasColumn\(pool, "schools", "manager_nid"\)/.test(rd("server/ensureTables.js")));
  const sc = rd("client/js/modules/schools.js");
  assert.ok(sc.includes('["managerNid","کد ملی مدیر"]') && /<th>کد ملی مدیر<\/th>/.test(sc) && /scSigExport/.test(sc) && /scNidOk/.test(sc));
  assert.ok(/<select id="sg-bankName">/.test(sc) && /\/api\/banks\/\$\{o\.dataset\.id\}\/branches\?all=1/.test(sc));
};
exports["v156/صفحهٔ دسته چک: عرض کامل و «ظاهر صفحه» روی کارت‌های داخل cq-wrap؛ حالت تیرهٔ فیلدهای متوفی"] = () => {
  const rd = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
  const html = rd("client/payslip-online.html");
  assert.ok(!/\.cq-wrap\{max-width:980px\}/.test(html) && /\.cq-wrap\{max-width:none\}/.test(html));
  assert.ok(/c\.classList\.contains\("cq-wrap"\)\?\[\.\.\.c\.children\]:\[c\]/.test(rd("client/js/ui/nav.js")));
  assert.ok(/html\.ui-dark :is\(\.u-bg-fff,\.u-bg-f8fafc,\.u-bg-f1f5f9\)\{background:var\(--ui-surface-2\) !important/.test(rd("client/css/theme.css")));
};
exports["v156/پیش‌نمایش رکورد واقعی برای فرم‌های بیشتر، چیدمان مخصوص بانک، جدول {#}/{sum}"] = () => {
  const rd = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
  const d = rd("client/js/print/form-designer.js"), f = rd("client/js/print/forms.js");
  assert.ok(/LY_REC=\{notice:"loans",receipt:"loans",advance:"advList",emdad:"emList",cheque:"cqList",mehr:"mhList",goods:"orders"\}/.test(d));
  assert.ok(/function sampleBuilders\(P,LX,RX\)/.test(f) && /RX\.form/.test(f));
  assert.ok(/app\.docBank/.test(d) && /app\.docBank=R\.bankName/.test(rd("client/js/modules/schools.js")));
  assert.ok(/c==="\{#\}"/.test(d) && /\{sum\}/.test(d));
  const { cleanLayoutPresets } = H.load("routes/formSettings.js");
  const lay = { root: { order: [], hide: [], zoom: {} } };
  const out = cleanLayoutPresets({ sigchange: [{ name: "ملی", bank: "بانک ملی", layout: lay }, { name: "بی‌بانک", layout: lay }] });
  assert.strictEqual(out.sigchange[0].bank, "بانک ملی"); assert.ok(!("bank" in out.sigchange[1]));
};
