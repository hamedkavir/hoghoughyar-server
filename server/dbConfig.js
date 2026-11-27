// تنظیم‌های استخر اتصال MySQL که از .env خوانده می‌شوند — نسخهٔ ۱۲۲، بند ۴۵ PLAN.md
// ماژول خالص است (بدون اتصال و بدون دسترسی به process.env مگر از طریق آرگومان) تا بدون MySQL قابل‌تست باشد.

const DEFAULT_CONNECTION_LIMIT = 10;   // مقدار پیشینِ ثابتِ db.js؛ نصب‌های موجود که متغیر را نگذاشته‌اند بدون تغییر می‌مانند
const MIN_CONNECTION_LIMIT = 1;
// سقف معقول: max_connections پیش‌فرض MySQL برابر ۱۵۱ است و این برنامه تک‌فرایندی است؛ ۱۰۰ اتصال هم برای آن بسیار زیاد است.
const MAX_CONNECTION_LIMIT = 100;

const bad = (raw) => {
  let shown = String(raw);
  if (shown.length > 40) shown = shown.slice(0, 40) + "…";
  const e = new Error(
    `DB_CONNECTION_LIMIT نامعتبر است (${JSON.stringify(shown)}): باید عدد صحیح مثبت بین ${MIN_CONNECTION_LIMIT} تا ${MAX_CONNECTION_LIMIT} باشد ` +
    `(بدون اعشار، علامت، نماد علمی یا ارقام فارسی). برای مقدار پیش‌فرض (${DEFAULT_CONNECTION_LIMIT}) خط آن را از server/.env حذف کنید.`
  );
  e.code = "INVALID_DB_CONNECTION_LIMIT";
  return e;
};

// تنظیم‌نشده (undefined/null) یا خالی/فقط فاصله ← پیش‌فرض (مثل بقیهٔ متغیرهای .env این پروژه که «خالی» را «تنظیم‌نشده» می‌گیرند)
// فقط رشتهٔ ده‌دهی ASCII پذیرفته می‌شود؛ هر مقدار دیگر (۰، منفی، اعشاری، 1e1، 0x10، +5، متن، ارقام فارسی، بیش از سقف) خطا می‌دهد، نه بازگشت بی‌صدا به پیش‌فرض.
function parseConnectionLimit(raw) {
  if (raw === undefined || raw === null) return DEFAULT_CONNECTION_LIMIT;
  if (typeof raw !== "string" && typeof raw !== "number") throw bad(raw);   // process.env همیشه رشته می‌دهد؛ آرایه/شیء/بولی نباید با تبدیل ضمنی («[]» ← «») به پیش‌فرض بروند
  const s = String(raw).trim();
  if (s === "") return DEFAULT_CONNECTION_LIMIT;
  if (!/^[0-9]+$/.test(s)) throw bad(raw);
  const n = Number(s);
  if (n < MIN_CONNECTION_LIMIT || n > MAX_CONNECTION_LIMIT) throw bad(raw);   // رقم‌های بسیار طولانی ← Infinity یا عدد بزرگ ← همین‌جا رد می‌شوند
  return n;
}

const connectionLimitFromEnv = (env) => parseConnectionLimit((env || {}).DB_CONNECTION_LIMIT);

module.exports = { parseConnectionLimit, connectionLimitFromEnv, DEFAULT_CONNECTION_LIMIT, MIN_CONNECTION_LIMIT, MAX_CONNECTION_LIMIT };
