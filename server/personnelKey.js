// کلید شناسایی فرد: «کد پرسنلی استاندارد» ۸ رقمی است (وارثان: ۸ رقم + «-» + کد ملی ۱۰ رقمی).
// اگر کدی کمتر یا بیشتر از ۸ رقم بود (مثلاً اشتباه تایپی در فایل بازنشستگان)، کد ملی ملاک شناسایی است:
//  - کدِ نامعتبر هرگز به‌تنهایی کلید فرد نیست؛ کلید، جفتِ (کد در فایل، کد ملیِ همان ردیف) است. پس دو ردیف با کد نامعتبرِ یکسان
//    ولی کد ملی متفاوت، هرکدام جداگانه به فرد درستِ خودشان وصل می‌شوند و اطلاعات هم را جایگزین نمی‌کنند.
//  - اگر در جدول personnel دقیقاً یک فرد با همان کد ملی هست، همان فرد (با کد خودش) استفاده می‌شود و ردیف تازه‌ای ساخته نمی‌شود.
//  - اگر کد ملی مبهم/تکراری است (چند فرد با همان کد ملی در personnel، کد نامعتبر مال فرد دیگری با کد ملی متفاوت، یا چند ردیف
//    هم‌کد/هم‌کدملی در همان فایل)، تطبیق خودکار انجام نمی‌شود و ردیف «skipped» با دلیل گزارش می‌شود.
// کدهای استاندارد (۸ رقم و قالب وارثان) هیچ‌جا تغییر نمی‌کنند.
const { toLatinDigits, padNid, isNid10 } = require("./textNormalize");

const STD_CODE = /^\d{8}$/;
const HEIR_CODE = /^\d{8}-\d{10}$/;
const clean = (c) => toLatinDigits(String(c == null ? "" : c)).trim();
const isStandardCode = (c) => { const t = clean(c); return STD_CODE.test(t) || HEIR_CODE.test(t); };
const chunk = (arr, n) => { const o = []; for (let i = 0; i < arr.length; i += n) o.push(arr.slice(i, i + n)); return o; };
const rawCode = (c) => String(c == null ? "" : c).trim();

// کلید ترکیبی (کد در فایل + کد ملی همان ردیف) برای Mapهای این ماژول و مصرف‌کنندگانش
const personKey = (code, nid) => `${rawCode(code)}\u0001${padNid(nid)}`;

const REASON_TEXT = {
  duplicate_nid: "چند فرد در پرسنل با همین کد ملی هستند؛ تطبیق خودکار انجام نشد",
  code_owned_by_other: "این کد پرسنلی در سیستم مال فردی با کد ملی دیگر است؛ تطبیق خودکار انجام نشد",
  same_code_different_nid: "چند ردیف با همین کد نامعتبر ولی کد ملی متفاوت (و بدون فرد هم‌کدملی در پرسنل)؛ تطبیق خودکار انجام نشد",
  duplicate_nid_in_file: "چند ردیف با کد‌های نامعتبر متفاوت و کد ملی یکسان در همین فایل؛ تطبیق خودکار انجام نشد",
};

// items: [{ code, nid }]  ←  { matched, skipped, unmatched } (همگی Map با کلید personKey(code, nid))
//  matched:   کد نامعتبر + کد ملی معتبرِ متعلق به دقیقاً یک فرد با کدی متفاوت ← { code: کد فرد موجود, nid, from: کد در فایل }
//  skipped:   تطبیق خودکار ممکن نیست (مبهم/تکراری/متعلق به دیگری) ← { code, nid, reason, message, candidates }؛ نباید نوشته شود
//  unmatched: فردِ هم‌کدملی نیست و تعارضی هم ندارد ← { code, nid } (مثل قبل با همان کد نوشته می‌شود و گزارش می‌شود)
async function resolveNonStandardCodes(q, items) {
  const matched = new Map(), skipped = new Map(), unmatched = new Map();
  const entries = new Map();
  for (const it of items || []) {
    const code = rawCode(it && it.code);
    if (!code || isStandardCode(code)) continue;
    const nid = padNid(it.nid);
    const key = personKey(code, nid);
    if (!entries.has(key)) entries.set(key, { key, code, nid, nidOk: isNid10(nid) });
  }
  if (!entries.size) return { matched, skipped, unmatched };

  // personnel: همهٔ افراد با همان کد ملی‌ها + دارندهٔ هر کد نامعتبر (برای جلوگیری از جایگزینی فرد دیگر)
  const byNid = new Map(), byCode = new Map();
  for (const part of chunk([...entries.values()], 1000)) {
    const nids = [...new Set(part.filter((e) => e.nidOk).map((e) => e.nid))];
    const codes = [...new Set(part.map((e) => e.code))];
    const [rows] = nids.length
      ? await q.query("SELECT code, national_id FROM personnel WHERE national_id IN (?) OR code IN (?)", [nids, codes])
      : await q.query("SELECT code, national_id FROM personnel WHERE code IN (?)", [codes]);
    for (const r of Array.isArray(rows) ? rows : []) {
      const c = rawCode(r.code), n = String(r.national_id == null ? "" : r.national_id).trim();
      byCode.set(c, n);
      if (n) { if (!byNid.has(n)) byNid.set(n, new Set()); byNid.get(n).add(c); }
    }
  }

  const skip = (e, reason, candidates) => skipped.set(e.key, { code: e.code, nid: e.nid, reason, message: REASON_TEXT[reason], candidates });
  const creates = [];
  for (const e of entries.values()) {
    const owners = e.nidOk ? (byNid.get(e.nid) || new Set()) : new Set();
    if (owners.size > 1) { skip(e, "duplicate_nid", [...owners]); continue; }
    if (owners.size === 1) {
      const only = [...owners][0];
      if (only !== e.code) { matched.set(e.key, { code: only, nid: e.nid, from: e.code }); continue; }
    }
    // فردِ هم‌کدملیِ دیگری نیست: کد نامعتبر کلید ردیف می‌شود؛ اگر این کد در personnel مال فردی با کد ملی دیگر است، رد می‌شود
    const holderNid = byCode.get(e.code);
    if (holderNid !== undefined && holderNid !== "" && holderNid !== e.nid) { skip(e, "code_owned_by_other", [e.code]); continue; }
    creates.push(e);
  }
  // درون همین فایل: یک کد برای چند کد ملی، یا یک کد ملی برای چند کدِ نامعتبر، تطبیق خودکار ندارد
  const count = (arr, f) => { const m = new Map(); for (const e of arr) { const k = f(e); m.set(k, (m.get(k) || 0) + 1); } return m; };
  const perCode = count(creates, (e) => e.code), perNid = count(creates.filter((e) => e.nidOk), (e) => e.nid);
  for (const e of creates) {
    if (perCode.get(e.code) > 1) skip(e, "same_code_different_nid", []);
    else if (e.nidOk && perNid.get(e.nid) > 1) skip(e, "duplicate_nid_in_file", []);
    else unmatched.set(e.key, { code: e.code, nid: e.nid });
  }
  return { matched, skipped, unmatched };
}

// سازگاری با نام قبلی: فقط موارد وصل‌شده (کلید: personKey(code, nid))
async function mapNonStandardCodes(q, items) { return (await resolveNonStandardCodes(q, items)).matched; }

// فهرست افراد (آبجکت‌هایی با فیلد کد و کد ملی) را درجا اصلاح می‌کند؛
// خروجی: { fixed: [{from,to,nid}], unmatched: [{code,nid}|{code,nid,skipped:true,reason,message}], skipped: [...] }
// ردیف‌هایی که تطبیق خودکارشان ممکن نیست، کدشان خالی می‌شود تا مصرف‌کنندگان (ردیفِ بدون کد را رد می‌کنند) چیزی ننویسند.
async function remapPeopleCodes(q, people, codeKey = "code", nidKey = "nationalId") {
  const r = await resolveNonStandardCodes(q, (people || []).map((p) => ({ code: p && p[codeKey], nid: p && p[nidKey] })));
  const fixed = [], unmatched = [], skipped = [], seen = new Set();
  for (const p of people || []) {
    if (!p || typeof p !== "object") continue;
    const code = rawCode(p[codeKey]);
    if (!code || isStandardCode(code)) continue;
    const key = personKey(code, p[nidKey]);
    const hit = r.matched.get(key), sk = r.skipped.get(key);
    if (hit) { p[codeKey] = hit.code; if (!seen.has(key)) { seen.add(key); fixed.push({ from: code, to: hit.code, nid: hit.nid }); } }
    else if (sk) {
      p[codeKey] = "";
      if (!seen.has(key)) { seen.add(key); const o = { code, nid: sk.nid, skipped: true, reason: sk.reason, message: sk.message }; skipped.push(o); unmatched.push(o); }
    } else if (!seen.has(key)) { seen.add(key); unmatched.push({ code, nid: padNid(p[nidKey]) || "" }); }
  }
  return { fixed, unmatched, skipped };
}
module.exports = { isStandardCode, personKey, resolveNonStandardCodes, mapNonStandardCodes, remapPeopleCodes };
