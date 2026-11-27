// نمایهٔ حافظه‌ای پرسنل برای جست‌وجوی فوری (بدون اسکن SQL با ده‌ها REPLACE تو در تو)
// کلید جست‌وجو هر فرد با همان نقشهٔ normalizeSearch ساخته می‌شود (ی/ي، ک/ك، ارقام، نیم‌فاصله، اعراب).
// اعتبار: درخواست نوشتن (POST/PUT/PATCH/DELETE) فقط روی مسیرهایی که جدول personnel یا deceased را تغییر می‌دهند
// (INVALIDATING_PATHS، نسخهٔ ۱۲۱ — بند ۴۲ PLAN) نمایه را باطل می‌کند؛ علاوه بر آن هر ۲ ثانیه با COUNT/MAX(updated_at)
// و حداکثر هر ۶۰ ثانیه بازسازی می‌شود. پیش از ۱۲۱ هر نوشتنی (ورود کاربر، تکه‌های بارگذاری بیمه، تنظیمات، ...) باطل می‌کرد.
const { normalizeSearch } = require("./textNormalize");
const collator = new Intl.Collator("fa");
let cache = null, checkedAt = 0, dirty = true;

function invalidate() { dirty = true; checkedAt = 0; }

// مسیرهای mount (routeTable.js) که نوشتنشان دادهٔ نمایه را عوض می‌کند. tests/test_personnel_index.js بررسی می‌کند
// هر فایل روتری که personnel/deceased را می‌نویسد (یا syncPersonnelFromPeriod را صدا می‌زند) این‌جا آمده باشد.
//   personnel        ویرایش/ورود/حذف پرسنل، تغییر وضعیت
//   periods          بارگذاری فیش (‎/api/periods/:id/people ← syncPersonnelFromPeriod: نام، کد ملی، حساب، وضعیت ...)
//   advances         حساب مساعده (advance_account، در جست‌وجوی «حساب/شبا»)
//   deceased         وضعیت «قطع رابطه» و نشان «درگذشته»
//   loan-queue، capital-increase، mehr-loans   ستون‌های دیگر personnel (updated_at فرد در نتیجهٔ جست‌وجو عوض می‌شود)
//   backup، admin    بازیابی پشتیبان و پاک‌سازی جدول‌ها
const INVALIDATING_PATHS = Object.freeze(["/api/personnel", "/api/periods", "/api/advances", "/api/deceased",
  "/api/loan-queue", "/api/capital-increase", "/api/mehr-loans", "/api/backup", "/api/admin"]);
const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
// مسیرهای Express به‌طور پیش‌فرض به بزرگی/کوچکی حروف حساس نیستند؛ مقایسه هم با حروف کوچک و در مرز «/» انجام می‌شود
function affectsIndex(method, urlPath) {
  if (READ_METHODS.has(String(method || "").toUpperCase())) return false;
  const p = String(urlPath || "").split("?")[0].toLowerCase();
  return INVALIDATING_PATHS.some((b) => p === b || p.startsWith(b + "/"));
}

async function build(pool) {
  const [rows] = await pool.query("SELECT id, code, first_name, last_name, national_id, job_title, workplace, workplace_code, mobile, bank_account, advance_account, shaba, status, gender, updated_at FROM personnel");
  let decSet = new Set();
  try { const [dr] = await pool.query("SELECT DISTINCT code FROM deceased"); decSet = new Set(dr.map((d) => String(d.code))); } catch (e) { /* جدول درگذشتگان هنوز نیست */ }
  const items = rows.map((r) => {
    const f = r.first_name || "", l = r.last_name || "";
    return {
      key: normalizeSearch([r.code, r.national_id, f + l, l + f].map((x) => (x == null ? "" : x)).join("|")),
      acc: normalizeSearch([r.bank_account, r.advance_account, r.shaba].map((x) => (x == null ? "" : x)).join("|")),
      mob: normalizeSearch(r.mobile == null ? "" : r.mobile).replace(/^0+/, ""),
      wp: normalizeSearch([r.workplace, r.workplace_code].map((x) => (x == null ? "" : x)).join("|")),
      out: { id: r.id, code: r.code, firstName: r.first_name, lastName: r.last_name, nationalId: r.national_id, jobTitle: r.job_title, workplace: r.workplace, gender: r.gender, mobile: r.mobile, bankAccount: r.bank_account, shaba: r.shaba, deceased: decSet.has(String(r.code)), status: r.status, updatedAt: r.updated_at },
    };
  });
  items.sort((a, b) => collator.compare(a.out.lastName || "", b.out.lastName || "") || collator.compare(a.out.firstName || "", b.out.firstName || ""));
  return items;
}

async function getIndex(pool) {
  const now = Date.now();
  if (cache && !dirty && now - checkedAt < 2000) return cache.items;
  const [[v]] = await pool.query("SELECT COUNT(*) AS c, MAX(updated_at) AS m FROM personnel");
  const ver = `${v.c}|${v.m ? new Date(v.m).getTime() : 0}`;
  checkedAt = now;
  if (cache && !dirty && cache.ver === ver && now - cache.at < 60000) return cache.items;
  const items = await build(pool);
  cache = { items, ver, at: now };
  dirty = false;
  return items;
}

// { q, status, page, pageSize } → { total, items }
// by: "" = کد/نام/کد ملی (پیش‌فرض)، "account" = حساب/شبا، "mobile" = تلفن همراه، "workplace" = محل خدمت، "all" = همه
async function searchPersonnel(pool, { q, status, by, page, pageSize }) {
  const all = await getIndex(pool);
  const nq = q ? normalizeSearch(q) : "";
  let list = all;
  if (nq) {
    if (by === "account") list = list.filter((x) => x.acc.includes(nq));
    else if (by === "mobile") { const m = nq.replace(/^0+/, ""); list = m ? list.filter((x) => x.mob.includes(m)) : list; }   // صفر اول موبایل در دیتا و جست‌وجو نادیده گرفته می‌شود
    else if (by === "workplace") list = list.filter((x) => x.wp.includes(nq));
    else if (by === "all") list = list.filter((x) => x.key.includes(nq) || x.acc.includes(nq) || x.wp.includes(nq) || x.mob.includes(nq.replace(/^0+/, "") || "\u0000"));
    else list = list.filter((x) => x.key.includes(nq));
  }
  if (status) list = list.filter((x) => x.out.status === status);
  const total = list.length;
  return { total, items: list.slice((page - 1) * pageSize, page * pageSize).map((x) => x.out) };
}
module.exports = { searchPersonnel, invalidate, affectsIndex, INVALIDATING_PATHS };
