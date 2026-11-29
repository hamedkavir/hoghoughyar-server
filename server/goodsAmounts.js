"use strict";
// v143 (بند ۶۵ PLAN.md) — مبلغ هر قلم درخواست کالا در گزارش‌های تجمیعی (mode=agg و mode=prod).
//
// مسئله: تعداد کالا اعشاری است (مثلاً ۰٫۵) و جمع ثبت‌شدهٔ سفارش = گرد(مجموع تعداد × قیمت)؛ اما گزارش‌ها هر قلم را جداگانه
// گرد می‌کردند و جمع قلم‌ها می‌توانست با مبلغ سفارش اختلاف ریالی پیدا کند (دو قلم ۰٫۵ × ۱۰۰۱ ← هر کدام ۵۰۰٫۵ ← ۵۰۱ + ۵۰۱ = ۱۰۰۲ ≠ ۱۰۰۱).
//
// روش (قطعی و قابل تکرار — «بزرگ‌ترین باقی‌مانده / Hamilton»):
//   ۱) مبلغ خام هر قلم = تعداد × قیمت واحد، دقیق (BigInt؛ هیچ ضرب اعشاری JavaScript در کار نیست).
//   ۲) پایهٔ هر قلم = بخش صحیح (کف) مبلغ خام آن.
//   ۳) اختلاف = مبلغ ثبت‌شدهٔ سفارش − مجموع پایه‌ها (عددی صحیح، بین ۰ و تعداد اقلام).
//   ۴) به همان تعداد قلم، هرکدام یک ریال اضافه می‌گیرند: ابتدا قلم با بزرگ‌ترین بخش اعشاری؛ در تساوی، قلم با شناسهٔ (id) کوچک‌تر.
//      ترتیب رکوردهای ورودی هیچ نقشی ندارد (کلید مرتب‌سازی = باقی‌مانده، سپس id ردیف قلم در دیتابیس).
//   نتیجه: مجموع قلم‌ها دقیقاً برابر مبلغ ثبت‌شدهٔ سفارش است و هر قلم کمتر از یک ریال با مبلغ خام خودش فاصله دارد.
//
// سفارش‌های قدیمی (که جمع‌شان با تنظیم قبلی roundGoods «به بالا رند» شده است): اگر مبلغ ثبت‌شده با مجموع خام بیش از نیم ریال
// فرق کند، آن اختلاف نه به هیچ قلمی اضافه می‌شود و نه چیزی در دیتابیس تغییر می‌کند؛ رفتار قبلی (گرد هر قلم) حفظ می‌شود.
// تشخیص «جدید/قدیمی» فقط از خود داده است (مبلغ ثبت‌شده در برابر مجموع دقیق اقلام)، بدون ستون یا پرچم تازه.

const MAX_SCALE = 40;
const pow10 = (k) => 10n ** BigInt(k);
// گرد به نزدیک‌ترین صحیح، نیمه به بالا (برای مقدار نامنفی؛ همان رفتار Math.round)
const roundDiv = (n, d) => (2n * n + d) / (2n * d);

// عدد اعشاری (Number یا رشته؛ مثل "2.50"، 0.1 یا 1e-7) ← { n: BigInt, s } با مقدار n / 10^s. نامعتبر، منفی یا نامتناهی ← null
function parseDecimal(v) {
  if (v === null || v === undefined) return null;
  const t = typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : String(v).trim();
  const m = /^\+?(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(t);
  if (!m) return null;
  let digits = m[1] + (m[2] || ""), s = (m[2] || "").length - (m[3] ? parseInt(m[3], 10) : 0);
  if (s < 0) { if (-s > MAX_SCALE) return null; digits += "0".repeat(-s); s = 0; }
  if (s > MAX_SCALE) return null;
  return { n: BigInt(digits), s };
}

// رفتار قبلی (نسخهٔ ۱۴۲) برای هر قلم: گرد(تعداد × قیمت)؛ فقط برای داده‌ای که قابل خواندن دقیق نیست یا سفارش قدیمیِ رندشده
const legacyAmount = (it, raw, D) => (raw ? Number(roundDiv(raw, D)) : Math.round(Number(it.qty) * Number(it.price)) || 0);

// items: [{ id, qty, price }] (هر ترتیبی)، total: مبلغ ثبت‌شدهٔ سفارش (ریال صحیح؛ null/نامعتبر = نامعلوم)
// → { mode: "allocated" | "legacy", amounts: Number[] هم‌ترتیب با items }
function allocate(items, total) {
  const n = items.length;
  const parsed = items.map((it) => { const q = parseDecimal(it.qty), p = parseDecimal(it.price); return q && p ? { n: q.n * p.n, s: q.s + p.s } : null; });
  const S = parsed.reduce((mx, r) => (r && r.s > mx ? r.s : mx), 0), D = pow10(S);
  const scaled = parsed.map((r) => (r ? r.n * pow10(S - r.s) : null));        // مبلغ خام × 10^S (صحیح)
  const legacy = () => ({ mode: "legacy", amounts: items.map((it, i) => legacyAmount(it, scaled[i], D)) });
  if (!n || scaled.some((x) => x === null)) return legacy();
  const T = parseDecimal(total);
  if (!T || T.n % pow10(T.s) !== 0n) return legacy();                         // مبلغ سفارش نامعلوم یا غیرصحیح
  const target = T.n / pow10(T.s);
  const sum = scaled.reduce((a, b) => a + b, 0n);
  const gap = target * D - sum;                                               // اختلاف مبلغ ثبت‌شده با مجموع دقیق، در واحد 1/D
  if ((gap < 0n ? -gap : gap) * 2n > D) return legacy();                      // بیش از نیم ریال: سفارش قدیمیِ رندشده (یا داده‌ای ناسازگار) — دست نمی‌زنیم
  const floors = scaled.map((x) => x / D), rems = scaled.map((x) => x % D);
  const extra = target - floors.reduce((a, b) => a + b, 0n);
  if (extra < 0n || extra > BigInt(n)) return legacy();                       // (از نظر ریاضی رخ نمی‌دهد؛ محافظ)
  const key = (it, i) => { const k = it.id === null || it.id === undefined ? NaN : Number(it.id); return Number.isFinite(k) ? k : i; };
  const order = items.map((it, i) => i).sort((a, b) => (rems[a] > rems[b] ? -1 : rems[a] < rems[b] ? 1 : 0) || key(items[a], a) - key(items[b], b) || a - b);
  const amounts = floors.slice();
  for (let j = 0; j < Number(extra); j++) amounts[order[j]] += 1n;
  return { mode: "allocated", amounts: amounts.map(Number) };
}

// ردیف‌های SQL گزارش (هر ردیف یک قلم: oid, iid, qty, unit_price, o_total) ← آرایهٔ مبلغ هم‌ترتیب با ردیف‌ها.
// ردیف‌ها بر اساس سفارش (oid) گروه می‌شوند؛ همهٔ اقلام یک سفارش همیشه در یک نتیجه‌اند (فیلترها فقط روی خود سفارش است).
// agg و prod هر دو فقط از همین تابع مبلغ می‌گیرند تا روش تخصیص یکی باشد.
function rowsAmounts(rows) {
  const out = new Array(rows.length), byOrder = new Map();
  rows.forEach((r, i) => { let g = byOrder.get(r.oid); if (!g) { g = []; byOrder.set(r.oid, g); } g.push(i); });
  for (const idx of byOrder.values()) {
    const r0 = rows[idx[0]];
    const res = allocate(idx.map((i) => ({ id: rows[i].iid, qty: rows[i].qty, price: rows[i].unit_price })), r0.o_total);
    idx.forEach((i, j) => { out[i] = res.amounts[j]; });
  }
  return out;
}

module.exports = { parseDecimal, allocate, rowsAmounts };
