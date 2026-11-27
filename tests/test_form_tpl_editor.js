// v126 — ویرایشگر قالب متن فرم‌های چاپی (client/js/print/forms.js): بدون alert()/confirm() بومی؛ پیام‌ها در #pvMsg و تأیید دو مرحله‌ای درون پنجره.
// اسکریپت درون پنجرهٔ ویرایشگر (tplJs) از روی منبع بیرون کشیده و در vm با document/window ساختگی اجرا می‌شود.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const SRC = fs.readFileSync(path.join(__dirname, "..", "client", "js", "print", "forms.js"), "utf8");
const START = SRC.indexOf("String.raw`", SRC.indexOf("const tplJs="));
const END = SRC.indexOf('`:"";', START);
assert.ok(START > 0 && END > START, "قالب tplJs در forms.js پیدا نشد");
const RAW = SRC.slice(START + "String.raw`".length, END)
  .replace(/\$\{JSON\.stringify\(formKey\)[^}]*\}/, JSON.stringify("tpl_x"))
  .replace(/\$\{JSON\.stringify\(lbl\)[^}]*\}/, JSON.stringify("برگهٔ آزمون"));
const NOOP_TEXT = "ارتباط با پنجرهٔ اصلی قطع شده است؛ این پنجره را ببندید و دوباره باز کنید.";
const tick = () => new Promise((r) => setTimeout(r, 0));

function harness(opener) {
  const els = {};
  const el = (id, extra) => (els[id] = Object.assign({ id, textContent: "", className: "", hidden: false, innerHTML: "", focused: 0, focus() { this.focused++; } }, extra));
  el("pvMsg"); el("pvConfirm", { hidden: true }); el("pvConfirmTxt"); el("pvNo"); el("docRoot");
  const slot = { getAttribute: (k) => ({ "data-slot": "tpl_x.a", "data-def": "پیش‌فرض" }[k]), cloneNode() { return { querySelectorAll: () => [], innerHTML: "متن تازه" }; } };
  const listeners = {};
  const native = [];
  const doc = {
    getElementById: (id) => els[id],
    querySelectorAll: (sel) => (sel === "#docRoot [data-slot]" ? [slot] : []),
    addEventListener: (t, fn) => { listeners[t] = fn; },
    createElement: () => ({ set innerHTML(v) { this.value = v; } }),
  };
  const ctx = { document: doc, window: { opener }, Promise, alert: (m) => native.push(["alert", m]), confirm: (m) => { native.push(["confirm", m]); return true; } };
  vm.createContext(ctx);
  vm.runInContext(RAW, ctx);
  return { ctx, els, native, listeners };
}

exports["tplEditor/منبع: هیچ alert() و confirm() بومی در ویرایشگر قالب نیست؛ دکمه‌ها و پیام‌ها درون پنجره‌اند"] = () => {
  assert.ok(!/\balert\(/.test(RAW) && !/\bconfirm\(/.test(RAW), "alert/confirm بومی در اسکریپت ویرایشگر");
  assert.ok(!/\balert\s*\(|\bconfirm\s*\(/.test(SRC.replace(/showAlert\(/g, "")), "alert/confirm در forms.js");
  assert.ok(/id="pvConfirm" role="alertdialog" aria-labelledby="pvConfirmTxt" hidden>/.test(SRC));
  assert.ok(/onclick="resetGo\(\)">بله، بازگردان<\/button><button class="alt2" id="pvNo" onclick="resetCancel\(\)">انصراف<\/button>/.test(SRC));
  assert.ok(/#pvMsg\.err\{color:#fca5a5\}/.test(SRC) && /#pvConfirm:not\(\[hidden\]\)\{display:inline-flex/.test(SRC));
  // چاپ: نوار ابزار (و تأیید داخل آن) در چاپ نمایش داده نمی‌شود
  assert.ok(/@media print\{[^`]*\.pv-bar\{display:none!important\}/.test(SRC));
};

exports["tplEditor/نبود پنجرهٔ اصلی: ذخیره و بازگردانی پیام خطا در #pvMsg می‌دهند، نه alert"] = async () => {
  for (const opener of [null, {}]) {
    const h = harness(opener);
    h.ctx.saveTpl();
    assert.strictEqual(h.els.pvMsg.textContent, NOOP_TEXT); assert.strictEqual(h.els.pvMsg.className, "err");
    h.ctx.resetTpl();
    assert.strictEqual(h.els.pvMsg.textContent, NOOP_TEXT); assert.strictEqual(h.els.pvConfirm.hidden, true, "بدون opener تأیید نباید باز شود");
    h.ctx.resetGo();
    assert.strictEqual(h.els.pvMsg.className, "err");
    assert.deepStrictEqual(h.native, []);
  }
};

exports["tplEditor/ذخیره: موفقیت، شکست (Promise و throw همزمان) و متن خطای امن بدون alert"] = async () => {
  const calls = [];
  let h = harness({ saveFormTpl: (fk, map) => { calls.push([fk, map]); return Promise.resolve(); } });
  h.ctx.saveTpl(); await tick(); await tick();
  assert.strictEqual(h.els.pvMsg.textContent, "ذخیره شد؛ از این به بعد همهٔ «برگهٔ آزمون»‌ها با این متن چاپ می‌شوند.");
  assert.strictEqual(h.els.pvMsg.className, "");
  assert.strictEqual(calls.length, 1); assert.strictEqual(calls[0][0], "tpl_x"); assert.deepStrictEqual(Object.keys(calls[0][1]), ["tpl_x.a"]);
  assert.deepStrictEqual(h.native, []);
  // رد Promise با Error و با رشته و با مقدار تهی
  for (const [rej, want] of [[new Error("دسترسی ندارید"), "دسترسی ندارید"], ["خطای متنی", "خطای متنی"], [undefined, "خطای نامشخص"]]) {
    h = harness({ saveFormTpl: () => Promise.reject(rej) });
    h.ctx.saveTpl(); await tick(); await tick();
    assert.strictEqual(h.els.pvMsg.textContent, want); assert.strictEqual(h.els.pvMsg.className, "err");
    assert.deepStrictEqual(h.native, []);
  }
  // استثنای همزمان (پنجرهٔ اصلی نیمه‌بسته)
  h = harness({ saveFormTpl: () => { throw new Error("boom"); } });
  h.ctx.saveTpl(); await tick();
  assert.strictEqual(h.els.pvMsg.textContent, "boom"); assert.strictEqual(h.els.pvMsg.className, "err");
  // متن خطا فقط با textContent نمایش داده می‌شود (نه innerHTML)
  h = harness({ saveFormTpl: () => Promise.reject(new Error("<img src=x onerror=alert(1)>")) });
  h.ctx.saveTpl(); await tick(); await tick();
  assert.strictEqual(h.els.pvMsg.textContent, "<img src=x onerror=alert(1)>"); assert.strictEqual(h.els.pvMsg.innerHTML, "");
};

exports["tplEditor/بازگردانی: تأیید دو مرحله‌ای؛ تا تأیید صریح چیزی صدا زده نمی‌شود و هشدار «همهٔ فرم‌های این نوع» می‌ماند"] = async () => {
  let n = 0;
  const h = harness({ resetFormTpl: () => { n++; return Promise.resolve(); }, rebuildDoc: () => "<b>پیش‌فرض</b>" });
  h.ctx.resetTpl();
  assert.strictEqual(h.els.pvConfirm.hidden, false);
  assert.strictEqual(h.els.pvConfirmTxt.textContent, "متن این فرم به حالت پیش‌فرض برگردد؟ (برای همهٔ «برگهٔ آزمون»‌ها)");
  assert.strictEqual(h.els.pvNo.focused, 1, "فوکوس باید روی «انصراف» (گزینهٔ امن) برود");
  assert.strictEqual(n, 0, "قبل از تأیید نباید بازگردانی شود");
  assert.deepStrictEqual(h.native, []);
  assert.strictEqual(h.els.docRoot.innerHTML, "");
};

exports["tplEditor/بازگردانی: انصراف (دکمه و Escape) هیچ تغییری نمی‌دهد"] = async () => {
  let n = 0;
  const h = harness({ resetFormTpl: () => { n++; return Promise.resolve(); }, rebuildDoc: () => "x" });
  h.ctx.resetTpl(); h.ctx.resetCancel();
  assert.strictEqual(h.els.pvConfirm.hidden, true); assert.strictEqual(h.els.pvMsg.textContent, "بازگردانی لغو شد."); assert.strictEqual(n, 0);
  h.ctx.resetTpl(); h.listeners.keydown({ key: "Enter" });
  assert.strictEqual(h.els.pvConfirm.hidden, false, "فقط Escape لغو می‌کند");
  h.listeners.keydown({ key: "Escape" });
  assert.strictEqual(h.els.pvConfirm.hidden, true); assert.strictEqual(n, 0);
  h.listeners.keydown({ key: "Escape" });   // وقتی تأیید بسته است اثری ندارد
  assert.strictEqual(h.els.pvMsg.textContent, "بازگردانی لغو شد.");
  // ذخیره هنگام باز بودن تأیید، آن را می‌بندد
  const h2 = harness({ saveFormTpl: () => Promise.resolve(), resetFormTpl: () => { n++; return Promise.resolve(); } });
  h2.ctx.resetTpl(); h2.ctx.saveTpl();
  assert.strictEqual(h2.els.pvConfirm.hidden, true); assert.strictEqual(n, 0);
};

exports["tplEditor/بازگردانی: تأیید صریح اجرا می‌کند؛ بازسازی سند، fit و پیام موفقیت؛ خطا در #pvMsg"] = async () => {
  let fitted = 0, resets = [];
  let h = harness({ resetFormTpl: (fk) => { resets.push(fk); return Promise.resolve(); }, rebuildDoc: (fk) => "<i>" + fk + "</i>" });
  h.ctx.fit = () => { fitted++; };
  h.ctx.resetTpl(); h.ctx.resetGo(); await tick(); await tick();
  assert.deepStrictEqual(resets, ["tpl_x"]);
  assert.strictEqual(h.els.pvConfirm.hidden, true);
  assert.strictEqual(h.els.docRoot.innerHTML, "<i>tpl_x</i>"); assert.strictEqual(fitted, 1);
  assert.strictEqual(h.els.pvMsg.textContent, "متن پیش‌فرض بازگردانده شد."); assert.strictEqual(h.els.pvMsg.className, "");
  assert.deepStrictEqual(h.native, []);
  // خطا: Promise رد شود
  h = harness({ resetFormTpl: () => Promise.reject(new Error("ذخیره نشد")), rebuildDoc: () => "x" });
  h.ctx.resetTpl(); h.ctx.resetGo(); await tick(); await tick();
  assert.strictEqual(h.els.pvMsg.textContent, "ذخیره نشد"); assert.strictEqual(h.els.pvMsg.className, "err"); assert.strictEqual(h.els.docRoot.innerHTML, "");
  // خطا: استثنای همزمان
  h = harness({ resetFormTpl: () => { throw new TypeError("بسته"); }, rebuildDoc: () => "x" });
  h.ctx.resetTpl(); h.ctx.resetGo(); await tick();
  assert.strictEqual(h.els.pvMsg.textContent, "بسته"); assert.strictEqual(h.els.pvMsg.className, "err");
  // خطا: rebuildDoc بعد از موفقیت بازگردانی (در همان زنجیره گرفته می‌شود)
  h = harness({ resetFormTpl: () => Promise.resolve(), rebuildDoc: () => { throw new Error("rebuild"); } });
  h.ctx.resetTpl(); h.ctx.resetGo(); await tick(); await tick();
  assert.strictEqual(h.els.pvMsg.textContent, "rebuild"); assert.strictEqual(h.els.pvMsg.className, "err");
  // پنجرهٔ اصلی بین نمایش تأیید و پاسخ بسته شود
  h = harness({ resetFormTpl: () => Promise.resolve(), rebuildDoc: () => "x" });
  h.ctx.resetTpl(); h.ctx.window.opener = null; h.ctx.resetGo();
  assert.strictEqual(h.els.pvMsg.textContent, NOOP_TEXT); assert.strictEqual(h.els.pvConfirm.hidden, true);
};
