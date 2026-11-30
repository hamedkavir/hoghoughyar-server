"use strict";
// v157: برچسب هاور ویرایشگر «چیدمان آزاد» — قاعدهٔ CSS ابزارک #lyTip انتخابگر و آکولاد باز نداشت
// (`position:fixed;…}` در ابتدای خط). مرورگر اعلان‌های بیرون از قاعده را دور می‌ریزد، پس ابزارک هیچ استایلی
// نمی‌گرفت و متنش (نام المان) بی‌استایل و در جریان صفحه ظاهر می‌شد، نه کنار نشانگر.
// این آزمون همان خرابی و مسیر کد هاور را می‌سنجد. بررسی واقعی مرورگر در tests/designer_browser.py (بخش v157) است.
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const HTML = path.join(ROOT, "client", "payslip-online.html");
const DESIGNER = path.join(ROOT, "client", "js", "print", "form-designer.js");
const OPEN = '<style id="appCss">';

function appCss() {
  const html = fs.readFileSync(HTML, "utf8");
  const i = html.indexOf(OPEN);
  assert.ok(i >= 0, `${OPEN} پیدا نشد`);
  const start = i + OPEN.length, end = html.indexOf("</style>", start);
  assert.ok(end > start, 'پایان <style id="appCss"> پیدا نشد');
  return html.slice(start, end);
}
// توضیحات CSS ممکن است آکولاد داشته باشند؛ پیش از هر شمارش حذف می‌شوند
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const ruleBody = (css, selector) => {
  const m = new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\{([^}]*)\\}").exec(css);
  return m ? m[1] : null;
};
// اسکن ساختاری: هر «{» باید انتخابگر داشته باشد و در سطح صفر هیچ «}» سرگردانی نباشد.
// اعلان‌های بی‌قاعده (خرابی v157) دقیقاً به‌صورت «}» بدون قاعدهٔ باز دیده می‌شوند.
// رشته‌های CSS (content:"…" و url("…")) در شمارش شمرده نمی‌شوند.
function scan(css) {
  const problems = [];
  let depth = 0, prelude = "", line = 1, quote = "", esc = false;
  for (const c of css) {
    if (c === "\n") { line++; continue; }
    if (quote) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === '"' || c === "'") { quote = c; prelude += c; continue; }
    if (c === "{") {
      if (!prelude.trim()) problems.push(`خط ${line}: بلوک بدون انتخابگر`);
      depth++; prelude = "";
    } else if (c === "}") {
      if (depth === 0) problems.push(`خط ${line}: «}» بدون قاعدهٔ باز (اعلان بیرون از قاعده)`);
      else depth--;
      prelude = "";
    } else if (c === ";") {
      prelude = "";
    } else {
      prelude += c;
    }
  }
  if (quote) problems.push("رشتهٔ CSS بسته نشده");
  if (depth !== 0) problems.push(`آکولادهای نامتوازن (${depth} بلوک باز مانده)`);
  return problems;
}

exports["v157: قاعدهٔ #lyTip با «#lyTip{» شروع می‌شود و استایل شناور را دارد"] = () => {
  const css = stripComments(appCss());
  assert.ok(/#lyTip\{position:fixed;/.test(css), "«#lyTip{position:fixed» پیدا نشد (انتخابگر/آکولاد باز گم شده)");
  const body = ruleBody(css, "#lyTip");
  assert.ok(body !== null, "قاعدهٔ #lyTip پیدا نشد");
  for (const decl of ["position:fixed", "z-index:99999", "pointer-events:none", "white-space:nowrap"]) {
    assert.ok(body.includes(decl), `#lyTip باید «${decl}» داشته باشد`);
  }
};

exports["v157: #lyDoc .ly-hov قاعدهٔ جدا و دست‌نخورده است (کادر چین‌آبی هاور)"] = () => {
  const css = stripComments(appCss());
  const body = ruleBody(css, "#lyDoc .ly-hov");
  assert.ok(body !== null, "قاعدهٔ #lyDoc .ly-hov پیدا نشد");
  assert.ok(body.includes("outline:1.5px dashed #2563eb"), "#lyDoc .ly-hov باید outline چین‌آبی خط‌چین داشته باشد");
  assert.ok(body.includes("outline-offset:1px"));
};

exports["v157: هیچ اعلانی بیرون از قاعده و هیچ «}» سرگردانی در appCss نیست (گارد همین خرابی)"] = () => {
  const problems = scan(stripComments(appCss()));
  assert.deepStrictEqual(problems, [], 'ساختار <style id="appCss"> خراب است:\n' + problems.join("\n"));
};

exports["v157: مسیر کد هاور — ساخت #lyTip، متن نام المان، جای نشانگر، پنهان با خروج و هنگام کشیدن"] = () => {
  const js = fs.readFileSync(DESIGNER, "utf8");
  const hover = /function lyHover\(e\)\{([\s\S]*?)\n\}/.exec(js);
  assert.ok(hover, "تابع lyHover پیدا نشد");
  const body = hover[1];
  assert.ok(body.includes('tip.id="lyTip"'), "#lyTip باید در کد ساخته شود");
  assert.ok(body.includes("tip.textContent=lyName(el)"), "متن ابزارک نام المان است");
  assert.ok(body.includes("tip.hidden=false") && body.includes("tip.hidden=true"), "ابزارک باید نمایش/پنهان شود");
  assert.ok(/tip\.style\.left=[^;]*e\.clientX/.test(body), "افقی ابزارک با مکان نشانگر تعیین می‌شود");
  assert.ok(/tip\.style\.top=[^;]*e\.clientY/.test(body), "عمودی ابزارک با مکان نشانگر تعیین می‌شود");
  assert.ok(/ly\.mv\|\|ly\.rs\|\|e\.buttons/.test(body), "هنگام کشیدن/تغییر اندازه برچسب پنهان می‌شود");
  assert.ok(/function lyHoverOff\(\)\{[^}]*#lyTip[^}]*hidden=true/.test(js), "lyHoverOff باید ابزارک را پنهان کند");
  assert.ok(/addEventListener\("mousemove",lyHover\)/.test(js), "حرکت موس به lyHover وصل است");
  assert.ok(/addEventListener\("mouseleave",lyHoverOff\)/.test(js), "خروج موس به lyHoverOff وصل است");
};
