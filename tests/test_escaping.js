// بند ۴۳ (v121): آزمون‌های بازگشتی Escape کردن HTML در کلاینت (esc، faId، unesc و جاسازی JSON در <script> پنجرهٔ چاپ).
// esc و faId همان کد واقعی core/util.js هستند که در یک VM اجرا می‌شود (بدون مرورگر و بدون وابستگی).
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const JS = path.join(__dirname, "..", "client", "js");
const read = (rel) => fs.readFileSync(path.join(JS, rel), "utf8");

function loadUtil() {
  const ctx = vm.createContext({});
  ctx.window = ctx;
  ctx.document = { querySelector: () => null };
  vm.runInContext(read("core/boot.js"), ctx, { filename: "core/boot.js" });
  vm.runInContext(read("core/util.js"), ctx, { filename: "core/util.js" });
  // const‌های سطح بالا روی globalThis نیستند ولی در همان context در دسترس‌اند
  return vm.runInContext("({ esc, faId, ESC_MAP })", ctx);
}
// unesc در print/forms.js تعریف شده؛ آن فایل هنگام بارگذاری به DOM نیاز دارد، پس فقط همان تعریف یک‌خطی خوانده می‌شود
function loadUnesc() {
  const line = read("print/forms.js").split("\n").find((l) => l.startsWith("const unesc="));
  assert.ok(line, "تعریف unesc در print/forms.js پیدا نشد");
  return vm.runInNewContext("(" + line.replace(/^const unesc=/, "").replace(/;\s*$/, "") + ")");
}
// رمزگشای مستقل موجودیت‌های HTML (فقط برای آزمون)، معادل کاری که مرورگر روی متن/ویژگی انجام می‌دهد
const decode = (s) => s.replace(/&(#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (m, e) => {
  const k = e.toLowerCase();
  if (k[0] === "#") return String.fromCodePoint(k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
  return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[k];
});

const SAMPLES = [
  "", "ساده", "O'Neil", 'a"b', "<script>alert(1)</script>", "&amp;", "&#39;", "x' onmouseover='alert(1)",
  '" autofocus onfocus="alert(1)', "</textarea><img src=x onerror=alert(1)>", "۱۲۳/45", "تست & <b>", "‌نیم‌فاصله",
];

exports["escaping/esc: هر پنج نویسهٔ حساس (& < > \" ') جایگزین می‌شوند؛ null/undefined ← رشتهٔ خالی"] = () => {
  const { esc, ESC_MAP } = loadUtil();
  assert.deepStrictEqual(Object.keys(ESC_MAP).sort(), ["\"", "&", "'", "<", ">"]);
  assert.strictEqual(esc(`&<>"'`), "&amp;&lt;&gt;&quot;&#39;");
  assert.strictEqual(esc(null), "");
  assert.strictEqual(esc(undefined), "");
  assert.strictEqual(esc(0), "0");
  assert.strictEqual(esc(false), "false");
  assert.strictEqual(esc("&amp;"), "&amp;amp;", "esc عمداً idempotent نیست؛ دوبار Escape نکنید");
};

exports["escaping/esc: در متن و هر دو نوع ویژگی (\"…\" و '…') نمی‌توان از بافت خارج شد و رمزگشایی همان مقدار را برمی‌گرداند"] = () => {
  const { esc } = loadUtil();
  for (const s of SAMPLES) {
    const e = esc(s);
    assert.ok(!/[<>"']/.test(e), `نویسهٔ خام حساس در خروجی: ${e}`);
    assert.strictEqual(decode(e), s);
    // ساخت واقعی ویژگی و متن: با یک تجزیهٔ ساده، مقدار ویژگی تا کوتیشن پایانی همان esc(s) است
    const dq = `<input value="${e}" data-x="1">`, sq = `<input value='${e}' data-x='1'>`;
    assert.strictEqual(dq.match(/value="([^"]*)"/)[1], e);
    assert.strictEqual(sq.match(/value='([^']*)'/)[1], e);
    assert.strictEqual(`<td>${e}</td>`.match(/<td>([^<]*)<\/td>/)[1], e);
  }
};

exports["escaping/faId(esc(x)): ارقام فارسی می‌شوند ولی موجودیت &#39; سالم می‌ماند (قبلاً «&#۳۹;» نمایش داده می‌شد)"] = () => {
  const { esc, faId } = loadUtil();
  assert.strictEqual(faId("1404/02/09"), "۱۴۰۴/۰۲/۰۹");
  assert.strictEqual(faId(1234567890), "۱۲۳۴۵۶۷۸۹۰");
  assert.strictEqual(faId(esc("O'Neil 12")), "O&#39;Neil ۱۲");
  assert.strictEqual(decode(faId(esc("A'1'2"))), "A'۱'۲");
  for (const s of SAMPLES) {
    const out = faId(esc(s));
    assert.ok(!/[<>"']/.test(out), `faId نباید Escape را بشکند: ${out}`);
    assert.ok(!/&#[۰-۹]/.test(out), `موجودیت خراب: ${out}`);
    // متن نمایش‌داده‌شده = همان متن با ارقام فارسی (نمونه‌هایی که خودشان «&#عدد;» خام دارند استثنا هستند)
    if (!/&#\d/.test(s)) assert.strictEqual(decode(out), s.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]));
  }
  // جهت عکس هم امن است: esc(faId(s)) هیچ نویسهٔ خامی باقی نمی‌گذارد
  for (const s of SAMPLES) assert.ok(!/[<>"']/.test(esc(faId(s))));
};

exports["escaping/unesc (print/forms.js) دقیقاً عکس esc است"] = () => {
  const { esc } = loadUtil();
  const unesc = loadUnesc();
  for (const s of SAMPLES) assert.strictEqual(unesc(esc(s)), s, `unesc(esc(${JSON.stringify(s)}))`);
};

exports["escaping/<script> پنجرهٔ چاپ: JSON.stringify با جایگزینی «<» جاسازی می‌شود (Escape کردن HTML جای آن را نمی‌گیرد)"] = () => {
  const src = read("print/forms.js");
  const line = src.split("\n").find((l) => l.includes("const tplJs=formKey?String.raw`var FK="));
  assert.ok(line, "تعریف tplJs پیدا نشد");
  assert.ok(line.includes('FK=${JSON.stringify(formKey).replace(/</g,"\\\\u003c")}'), "FK باید script-safe باشد");
  assert.ok(line.includes('LBL=${JSON.stringify(lbl).replace(/</g,"\\\\u003c")}'), "LBL باید script-safe باشد");
  // رفتار همان عبارت: داده‌ای با تگ بستن script نمی‌تواند اسکریپت را ببندد و همان مقدار را در JS برمی‌گرداند
  const enc = (v) => JSON.stringify(v).replace(/</g, "\\u003c");
  for (const v of ["</script><img src=x onerror=alert(1)>", "a\"b'c", "<!--", "فرم «وام»"]) {
    const js = `var V=${enc(v)};`;
    assert.ok(!/<\//.test(js) && !/<!--/.test(js));
    assert.strictEqual(vm.runInNewContext(js + "V"), v);
  }
  // HTML-escape برای بافت JS کافی/درست نیست: &quot; داخل رشتهٔ JS همان متن خام می‌ماند
  const { esc } = loadUtil();
  assert.notStrictEqual(vm.runInNewContext(`"${esc('a"b')}"`), 'a"b');
};

// نگهبان بازگشتی برای جاهایی که در ممیزی بند ۴۳ اصلاح شدند (داده‌های متنی/ورودی کاربر در HTML)
exports["escaping/نگهبان: مکان‌های اصلاح‌شدهٔ ممیزی بند ۴۳ Escape شده باقی می‌مانند"] = () => {
  const must = [
    ["modules/deceased.js", "<td>${esc(dcKindName(x.kind))}</td>"],
    ["modules/life.js", "num:faId(esc(pol.number))"],
    ["core/person-picker.js", "faId(esc(k[key]))"],
    ["loans/loan-queue.js", 'aria-label="${esc(ov.label||'],
    ["modules/services.js", "faId(esc(kcd.capital))"],
    ["loans/vefagh.js", "faId(esc(cd.capital))"],
  ];
  for (const [f, s] of must) assert.ok(read(f).includes(s), `${f}: «${s}» پیدا نشد`);
  const mustNot = [
    ["modules/deceased.js", "<td>${dcKindName("],
    ["modules/life.js", "faId(pol.number)"],
    ["loans/vefagh.js", "faId(cd."],
    ["loans/vefagh.js", "faId(kcx."],
    ["loans/loans.js", "faId(kcx."],
    ["modules/services.js", "faId(kcd."],
  ];
  for (const [f, s] of mustNot) assert.ok(!read(f).includes(s), `${f}: الگوی بدون Escape «${s}» برگشته است`);
};
