// v145: اسکریپت داخل پنجرهٔ چاپ (printDoc) باید بدون خطای نحوی کامپایل شود و چاپ خودکار را اجرا کند.
// پیش‌تر `${tplJs}${fitJs}${autoJs}` بدون جداکننده چسبانده می‌شد ← SyntaxError ← نه print خودکار، نه fit، نه ذخیرهٔ قالب.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const SRC = fs.readFileSync(path.join(__dirname, "..", "client", "js", "print", "forms.js"), "utf8");
const grab = (anchor) => {
  const a = SRC.indexOf(anchor);
  assert.ok(a > 0, "پیدا نشد: " + anchor);
  const s = SRC.indexOf("String.raw`", a) + "String.raw`".length;
  return SRC.slice(s, SRC.indexOf("`", s));
};
const TPL = (() => {
  const s = SRC.indexOf("String.raw`", SRC.indexOf("const tplJs=")) + "String.raw`".length, e = SRC.indexOf('`:"";', s);
  return SRC.slice(s, e).replace(/\$\{JSON\.stringify\(formKey\)[^}]*\}/, JSON.stringify("tpl_x")).replace(/\$\{JSON\.stringify\(lbl\)[^}]*\}/, JSON.stringify("برگه"));
})();
const FIT_TRUE = grab("const fitJs=fit===true?");
const FIT_A4L = grab(':fit==="a4l"?');
const AUTO = grab("const autoJs=auto?");
const M = SRC.match(/<script>(\$\{tplJs\}[\s\S]*?)<\\\/script>/);
assert.ok(M, "عبارت <script>…</script> در printDoc پیدا نشد");
// v153: ${LY_AF_JS} = متن تابع lyAF (کوچک‌شدن خودکار قلم) + قلاب‌ها؛ همان متن واقعی از form-designer.js گرفته می‌شود تا نحو آن هم آزموده شود
const DES = fs.readFileSync(path.join(__dirname, "..", "client", "js", "print", "form-designer.js"), "utf8");
const AF_FN = DES.slice(DES.indexOf("function lyAF(root){"), DES.indexOf("\n}\nconst LY_AF_JS") + 2);
const AF_JS = AF_FN + ";function _lyaf(){lyAF(document)}window.addEventListener('beforeprint',_lyaf);document.addEventListener('DOMContentLoaded',function(){(document.fonts?document.fonts.ready:Promise.resolve()).then(_lyaf)});";
const build = (fitJs) => M[1].replace("${tplJs}", () => TPL).replace("${fitJs}", () => fitJs).replace("${autoJs}", () => AUTO).replace('${typeof LY_AF_JS==="string"?LY_AF_JS:""}', () => AF_JS);

function run(code) {
  const handlers = {}, printed = [];
  const el = () => ({ checked: false, hidden: true, textContent: "", className: "", classList: { add() {}, remove() {} }, style: {}, addEventListener() {}, getBoundingClientRect: () => ({ height: 0 }) });
  const document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: (t, f) => { (handlers[t] = handlers[t] || []).push(f); }, createElement: () => el(), fonts: undefined };
  const window = { opener: null, focus() {}, print: () => printed.push(1), addEventListener: () => {} };
  const ctx = { document, window, Promise, setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem() {} } };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  (handlers.DOMContentLoaded || []).forEach((f) => f());
  return new Promise((res) => setTimeout(() => res({ printed: printed.length, ctx }), 400));
}

for (const [name, fit] of [["A5/A4 عمودی (fit=true)", FIT_TRUE], ["A4 افقی (fit=a4l)", FIT_A4L], ["بدون fit", ""]]) {
  exports[`v145/اسکریپت پنجرهٔ چاپ — ${name}: بدون خطای نحوی؛ print خودکار یک بار؛ saveTpl تعریف می‌شود`] = async () => {
    const code = build(fit);
    assert.doesNotThrow(() => new vm.Script(code), "SyntaxError در اسکریپت پنجرهٔ چاپ");
    const r = await run(code);
    assert.strictEqual(r.printed, 1, "window.print باید یک بار صدا زده شود");
    assert.strictEqual(typeof r.ctx.saveTpl, "function");
    if (fit) assert.strictEqual(typeof r.ctx.fit, "function");
  };
}
exports["v145/حساسیت: چسباندن بدون جداکننده (رفتار قبلی) خطای نحوی می‌دهد؛ منبع از جداکننده استفاده می‌کند"] = () => {
  assert.throws(() => new vm.Script(TPL + FIT_TRUE + AUTO), SyntaxError);
  assert.ok(/\$\{tplJs\}\s*;\s*\$\{fitJs\}\s*;\s*\$\{autoJs\}/.test(M[1]), "بین tplJs، fitJs و autoJs باید ; باشد");
};
