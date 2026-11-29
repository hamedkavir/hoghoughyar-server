// v144: openPrintWindow — اگر مرورگر window.open را ببندد (مثلاً کلید F5)، تأیید می‌آید و کلیک روی آن پنجره را باز می‌کند
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const SRC = fs.readFileSync(path.join(__dirname, "..", "client", "js", "print", "forms.js"), "utf8");
const START = SRC.indexOf("function openPrintWindow(html){");
const END = SRC.indexOf("\n}\n", START) + 3;
assert.ok(START > 0 && END > START, "openPrintWindow در forms.js پیدا نشد");
const FN = SRC.slice(START, END);

function rig(opens) {   // opens: پیاده‌سازی window.open در هر فراخوانی (به ترتیب)
  const written = [], confirms = [], alerts = [];
  let n = 0;
  const win = { document: { open() {}, write(h) { written.push(h); }, close() {} } };
  const ctx = {
    window: { open: () => (opens[n++] ? win : null) },
    showConfirm: (msg, yes) => confirms.push({ msg, yes }),
    showAlert: (m) => alerts.push(m),
  };
  vm.createContext(ctx);
  vm.runInContext(FN, ctx);
  return { ctx, written, confirms, alerts, calls: () => n };
}

exports["v144/چاپ: پنجره باز شد ← مستقیم نوشته می‌شود؛ تأیید/هشدار نمی‌آید"] = () => {
  const r = rig([true]);
  r.ctx.openPrintWindow("<html>فرم</html>");
  assert.deepStrictEqual(r.written, ["<html>فرم</html>"]);
  assert.strictEqual(r.confirms.length, 0); assert.strictEqual(r.alerts.length, 0);
};
exports["v144/چاپ: مرورگر مسدود کرد (F5) ← پنجرهٔ تأیید؛ کلیک تأیید پنجره را باز می‌کند و فرم نوشته می‌شود"] = () => {
  const r = rig([false, true]);
  r.ctx.openPrintWindow("<html>فرم</html>");
  assert.strictEqual(r.written.length, 0, "تا کلیک چیزی باز نشده");
  assert.strictEqual(r.confirms.length, 1);
  assert.ok(/F5/.test(r.confirms[0].msg) && /تأیید/.test(r.confirms[0].msg));
  r.confirms[0].yes();
  assert.deepStrictEqual(r.written, ["<html>فرم</html>"]);
  assert.strictEqual(r.alerts.length, 0);
  assert.strictEqual(r.calls(), 2);
};
exports["v144/چاپ: بعد از کلیکِ تأیید هم مسدود بود ← پیام اجازهٔ پاپ‌آپ، بدون حلقهٔ بی‌پایان"] = () => {
  const r = rig([false, false]);
  r.ctx.openPrintWindow("x");
  r.confirms[0].yes();
  assert.strictEqual(r.written.length, 0);
  assert.strictEqual(r.alerts.length, 1); assert.ok(/پاپ‌آپ/.test(r.alerts[0]));
  assert.strictEqual(r.confirms.length, 1, "تأیید دوباره باز نمی‌شود");
};
exports["v144/printDoc از openPrintWindow استفاده می‌کند و window.open خام ندارد"] = () => {
  const i = SRC.indexOf("function printDoc("), j = SRC.indexOf("function openPrintWindow(");
  assert.ok(/openPrintWindow\(printFontFix\(doc\)\)/.test(SRC.slice(i, j)));
  assert.ok(!/window\.open\(/.test(SRC.slice(i, j)));
};
