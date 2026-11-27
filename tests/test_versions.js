// سازگاری نسخه‌ها و وابستگی‌ها و کش کلاینت — نسخهٔ ۱۲۳، بند ۴۶ PLAN.md
// همه‌چیز بدون شبکه و بدون npm install: package.json، package-lock.json، CHANGELOG.md و client/ مستقیم خوانده می‌شوند.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const H = require("./helpers");
const L = require("./cacheLock");

const SRV = H.SRV, ROOT = path.join(SRV, "..");
const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const pkg = () => readJson(path.join(SRV, "package.json"));
const lock = () => readJson(path.join(SRV, "package-lock.json"));
const BUILTIN = new Set(require("module").builtinModules.concat(require("module").builtinModules.map((m) => "node:" + m)));
const ver3 = (v) => String(v).split("-")[0].split(".").map((x) => Number(x) || 0).concat([0, 0, 0]).slice(0, 3);
const cmp = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };

// آخرین نسخهٔ CHANGELOG: عنوان «## نسخهٔ v123 (...)» ← [123, 0]؛ «v118_3» ← [118, 3]؛ بیشینهٔ همهٔ عنوان‌ها (نه فقط آخرین خط)
function latestRelease() {
  const text = fs.readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8");
  let best = null;
  for (const m of text.matchAll(/^##\s+\S+\s+v(\d+)(?:_(\d+))?/gm)) {
    const r = [Number(m[1]), Number(m[2] || 0)];
    if (!best || r[0] > best[0] || (r[0] === best[0] && r[1] > best[1])) best = r;
  }
  assert.ok(best, "هیچ عنوان نسخه‌ای در CHANGELOG.md پیدا نشد");
  return best;
}

exports["بند ۴۶/نسخه: version در package.json و package-lock.json برابر آخرین نسخهٔ CHANGELOG است (vN ← N.0.0، vN_M ← N.M.0)"] = async () => {
  const [major, minor] = latestRelease();
  const want = `${major}.${minor}.0`;
  assert.strictEqual(pkg().version, want, `package.json باید ${want} باشد (آخرین عنوان CHANGELOG)`);
  const l = lock();
  assert.strictEqual(l.version, want, "version سطح بالای package-lock.json");
  assert.strictEqual(l.packages[""].version, want, "version ورودی ریشهٔ package-lock.json");
  assert.strictEqual(l.name, pkg().name);
  assert.strictEqual(l.packages[""].name, pkg().name);
};

exports["بند ۴۶/وابستگی: ورودی ریشهٔ قفل (dependencies، engines) با package.json یکی است و نسخهٔ قفل‌شده در بازهٔ caret می‌گنجد"] = async () => {
  const p = pkg(), l = lock(), root = l.packages[""];
  assert.strictEqual(l.lockfileVersion, 3);
  assert.deepStrictEqual(root.dependencies, p.dependencies, "dependencies ریشهٔ قفل با package.json یکی نیست ← npm install --package-lock-only");
  assert.deepStrictEqual(root.engines, p.engines, "engines ریشهٔ قفل با package.json یکی نیست");
  assert.ok(!p.devDependencies && !root.devDependencies, "devDependencies تعریف شده؛ این تست و سازگاری قفل را بازبینی کنید");
  for (const [name, range] of Object.entries(p.dependencies)) {
    const m = /^\^(\d+)\.(\d+)\.(\d+)$/.exec(range);
    assert.ok(m && Number(m[1]) >= 1, `${name}: بازهٔ «${range}» پشتیبانی نمی‌شود (فقط ^X.Y.Z با X≥1)؛ این تست را گسترش دهید`);
    const e = l.packages["node_modules/" + name];
    assert.ok(e, `${name} در قفل نیست`);
    const got = ver3(e.version), min = [Number(m[1]), Number(m[2]), Number(m[3])];
    assert.ok(got[0] === min[0] && cmp(got, min) >= 0, `${name}@${e.version} در بازهٔ ${range} نیست`);
  }
};

exports["بند ۴۶/وابستگی: همهٔ ورودی‌های قفل کامل‌اند (version، resolved، integrity؛ فقط registry.npmjs.org؛ نام tarball با نسخه می‌خواند)"] = async () => {
  const entries = Object.entries(lock().packages).filter(([k]) => k !== "");
  assert.ok(entries.length > 50, "تعداد ورودی‌های قفل غیرعادی است: " + entries.length);
  for (const [k, e] of entries) {
    assert.ok(k.startsWith("node_modules/"), k);
    for (const f of ["version", "resolved", "integrity"]) assert.ok(e[f], `${k}: ${f} ندارد`);
    assert.ok(/^https:\/\/registry\.npmjs\.org\//.test(e.resolved), `${k}: منبع غیرمنتظره ${e.resolved}`);
    assert.ok(/^sha(512|256|1)-[A-Za-z0-9+/=]+$/.test(e.integrity), `${k}: integrity نامعتبر`);
    const base = k.split("node_modules/").pop().split("/").pop();
    assert.ok(e.resolved.endsWith(`/${base}-${e.version}.tgz`), `${k}: tarball ${e.resolved} با نسخهٔ ${e.version} نمی‌خواند`);
  }
};

exports["بند ۴۶/وابستگی: engines.node حداقل مشخص دارد و هیچ بستهٔ قفل‌شده Node جدیدتری نمی‌خواهد"] = async () => {
  const m = /^>=(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(pkg().engines && pkg().engines.node || "");
  assert.ok(m, "engines.node باید به شکل >=X.Y باشد");
  const min = [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)];
  for (const [k, e] of Object.entries(lock().packages)) {
    const r = /^>=\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec((e.engines && e.engines.node) || "");
    if (!r) continue;
    assert.ok(cmp([Number(r[1]), Number(r[2] || 0), Number(r[3] || 0)], min) <= 0, `${k || "(ریشه)"} به Node ${e.engines.node} نیاز دارد؛ engines پروژه ${pkg().engines.node} است`);
  }
};

exports["بند ۴۶/وابستگی: هر require غیرنسبی در server/ یا ماژول داخلی Node است یا در dependencies آمده؛ هر dependency جایی استفاده شده است"] = async () => {
  const deps = new Set(Object.keys(pkg().dependencies));
  const used = new Set();
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    if (f.name === "node_modules") continue;
    const p = path.join(d, f.name);
    if (f.isDirectory()) walk(p);
    else if (f.name.endsWith(".js")) {
      const s = fs.readFileSync(p, "utf8");
      for (const m of s.matchAll(/require\(\s*["']([^"'./][^"']*)["']\s*\)/g)) {
        const name = m[1].startsWith("@") ? m[1].split("/").slice(0, 2).join("/") : m[1].split("/")[0];
        assert.ok(BUILTIN.has(name) || deps.has(name), `${path.relative(ROOT, p)} ← require("${m[1]}") در package.json نیست`);
        if (deps.has(name)) used.add(name);
      }
    }
  } };
  walk(SRV);
  for (const d of deps) assert.ok(used.has(d), `وابستگی ${d} در server/ استفاده نشده ولی در package.json هست`);
};

exports["بند ۴۶/کش: هر فایل js/css محلی در HTML وجود دارد، ?v= عدد صحیح و یکتا دارد، از نسخهٔ فعلی بزرگ‌تر نیست و ترتیب اسکریپت‌ها = manifest.json"] = async () => {
  const html = fs.readFileSync(L.HTML, "utf8");
  const refs = L.versionedRefs(html);           // تکرار یک فایل خطا می‌دهد
  const release = Number(pkg().version.split(".")[0]);
  for (const [rel, v] of Object.entries(refs)) {
    assert.ok(fs.existsSync(path.join(L.CLIENT_DIR, rel)), `${rel} در HTML هست ولی روی دیسک نیست`);
    assert.ok(Number.isInteger(v) && v >= 1 && v <= release, `${rel}: ?v=${v} باید بین ۱ و نسخهٔ فعلی (${release}) باشد`);
  }
  // هر آدرس js/ یا css/ بدون ?v= (جز فونت‌ها) ممنوع است: staticCache فقط برای ?v= کش بلندمدت می‌دهد و بقیه no-cache اند، ولی نسخه‌بندی یکدست می‌ماند
  const all = [...html.matchAll(/(?:src|href)="(\.?\/?(?:js|css)\/[^"]+)"/g)].map((m) => m[1]);
  for (const a of all) assert.ok(/\?v=\d+$/.test(a), `${a} بدون ?v= است`);
  const scripts = Object.keys(refs).filter((r) => r.startsWith("js/")).map((r) => r.slice(3));
  assert.deepStrictEqual(scripts, readJson(path.join(L.CLIENT_DIR, "js", "manifest.json")), "ترتیب/فهرست تگ‌های script با js/manifest.json یکی نیست");
};

exports["بند ۴۶/کش: قفل tests/client_cache_lock.json دقیقاً با ?v= و محتوای فعلی فایل‌های کلاینت می‌خواند"] = async () => {
  const problems = L.diff(L.readLock().files, L.current());
  const text = problems.map((p) => p.problem === "changed_without_bump"
    ? `${p.file}: محتوا عوض شده ولی ?v=${p.v} بالا نرفته (قفل: ${p.lockV}) ← ?v= را بالا ببرید`
    : `${p.file}: ${p.problem}`).join("\n");
  assert.strictEqual(problems.length, 0, "\n" + text + "\nپس از اصلاح: node tests/update_cache_lock.js");
};

exports["بند ۴۶/کش (رگرسیون): ۱۳ فایلی که در v121 بدون bump تغییر کرده بودند اکنون ?v ≥ ۱۲۳ دارند"] = async () => {
  const stale = ["core/workspace.js", "payslip/sheet.js", "inventory/inventory.js", "modules/insurance.js", "modules/monthly-changes.js",
    "settings/backup.js", "dashboard/dashboard.js", "loans/advances.js", "loans/mehr.js", "personnel/profile.js", "reports/closings.js", "reports/reports.js", "ui/nav.js"];
  const refs = L.versionedRefs();
  for (const f of stale) assert.ok(refs["js/" + f] >= 123, `js/${f}: ?v=${refs["js/" + f]} هنوز کهنه است (کمتر از ۱۲۳)`);
};

exports["بند ۴۶/cacheLock: hashFile به BOM و CRLF حساس نیست ولی به تغییر محتوا حساس است"] = async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "cl-"));
  const w = (n, c) => { const f = path.join(d, n); fs.writeFileSync(f, c); return L.hashFile(f); };
  const lf = w("a.js", "line1\nline2\n");
  assert.strictEqual(w("b.js", "line1\r\nline2\r\n"), lf, "CRLF");
  assert.strictEqual(w("c.js", "\uFEFFline1\nline2\n"), lf, "BOM");
  assert.notStrictEqual(w("d.js", "line1\nline2 \n"), lf, "تغییر محتوا");
  assert.match(lf, /^[0-9a-f]{16}$/);
};

exports["بند ۴۶/cacheLock: diff تغییر بدون bump، قفل کهنه، فایل افزوده/حذف‌شده را از هم جدا می‌کند"] = async () => {
  const lockF = { "js/a.js": { v: 5, sha256: "aaa" }, "js/b.js": { v: 5, sha256: "bbb" }, "js/c.js": { v: 5, sha256: "ccc" }, "js/gone.js": { v: 1, sha256: "g" }, "js/ok.js": { v: 5, sha256: "ooo" } };
  const cur = { "js/a.js": { v: 5, sha256: "CHANGED" }, "js/b.js": { v: 6, sha256: "CHANGED" }, "js/c.js": { v: 6, sha256: "ccc" }, "js/new.js": { v: 1, sha256: "n" }, "js/ok.js": { v: 5, sha256: "ooo" } };
  const by = Object.fromEntries(L.diff(lockF, cur).map((p) => [p.file, p.problem]));
  assert.deepStrictEqual(by, { "js/a.js": "changed_without_bump", "js/b.js": "lock_outdated", "js/c.js": "lock_outdated", "js/new.js": "missing_in_lock", "js/gone.js": "not_in_html" });
  assert.deepStrictEqual(L.diff(lockF, { "js/ok.js": { v: 5, sha256: "ooo" } }).map((p) => p.file), ["js/a.js", "js/b.js", "js/c.js", "js/gone.js"], "فایل‌های حذف‌شده از HTML");
  // ?v= پایین‌تر از قفل هم با محتوای تغییرکرده «بدون bump» حساب می‌شود
  assert.strictEqual(L.diff({ "js/a.js": { v: 5, sha256: "x" } }, { "js/a.js": { v: 4, sha256: "y" } })[0].problem, "changed_without_bump");
};

exports["بند ۴۶/update_cache_lock.js: تغییر بدون bump را رد می‌کند و قفل دست‌نخورده می‌ماند؛ با bump قفل به‌روز می‌شود"] = async () => {
  // نسخهٔ موقت پروژه: tests/(cacheLock، update_cache_lock، قفل) + client/(js، css، html)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cache-lock-"));
  fs.mkdirSync(path.join(tmp, "tests"));
  for (const f of ["cacheLock.js", "update_cache_lock.js", "client_cache_lock.json"]) fs.copyFileSync(path.join(__dirname, f), path.join(tmp, "tests", f));
  fs.mkdirSync(path.join(tmp, "client"));
  fs.cpSync(path.join(L.CLIENT_DIR, "js"), path.join(tmp, "client", "js"), { recursive: true });
  fs.cpSync(path.join(L.CLIENT_DIR, "css"), path.join(tmp, "client", "css"), { recursive: true });
  fs.copyFileSync(L.HTML, path.join(tmp, "client", "payslip-online.html"));
  const run = () => spawnSync(process.execPath, [path.join(tmp, "tests", "update_cache_lock.js")], { encoding: "utf8", timeout: 60000 });
  const lockFile = path.join(tmp, "tests", "client_cache_lock.json");
  const target = path.join(tmp, "client", "js", "core", "util.js"), htmlFile = path.join(tmp, "client", "payslip-online.html");

  let r = run();
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  assert.ok(r.stdout.includes("از قبل به‌روز است"), r.stdout);

  fs.appendFileSync(target, "\n// تغییر آزمایشی\n");
  const before = fs.readFileSync(lockFile, "utf8");
  r = run();
  assert.strictEqual(r.status, 1, "تغییر بدون bump باید رد شود: " + r.stdout + r.stderr);
  assert.ok(r.stderr.includes("js/core/util.js"), r.stderr);
  assert.strictEqual(fs.readFileSync(lockFile, "utf8"), before, "قفل نباید عوض شود");

  const html = fs.readFileSync(htmlFile, "utf8");
  const bumped = html.replace(/(js\/core\/util\.js\?v=)(\d+)/, (m, a, v) => a + (Number(v) + 1));
  assert.notStrictEqual(bumped, html, "الگوی ?v= پیدا نشد");
  fs.writeFileSync(htmlFile, bumped);
  r = run();
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  assert.ok(r.stdout.includes("js/core/util.js"), r.stdout);
  const after = JSON.parse(fs.readFileSync(lockFile, "utf8")).files["js/core/util.js"];
  assert.strictEqual(after.v, JSON.parse(before).files["js/core/util.js"].v + 1);
  r = run();
  assert.ok(r.stdout.includes("از قبل به‌روز است"), "اجرای دوم باید بدون تغییر باشد: " + r.stdout);
  fs.rmSync(tmp, { recursive: true, force: true });
};

// تعداد پیکربندی‌های css_harness در README: ۸ (روشن/تیره × RTL/LTR × دسکتاپ/موبایل) + ۲ پیکربندی فشرده = ۱۰ (v123_1)
exports["بند ۴۶/مستندات: تعداد پیکربندی‌های css_harness در README با خود هارنس یکی است"] = async () => {
  const harnessDir = __dirname;
  const src = fs.readFileSync(path.join(harnessDir, "css_harness.py"), "utf8");
  const stated = /compact\s*=\s*(\d+)\)/.exec(src);
  assert.ok(stated, "عدد کل پیکربندی‌ها در توضیح ابتدای css_harness.py پیدا نشد");
  const want = Number(stated[1]);
  const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
  const line = readme.split("\n").find((l) => l.includes("css_harness.py snap"));
  assert.ok(line, "خط css_harness.py snap در README نیست");
  const m = /([۰-۹0-9]+)\s*پیکربندی/.exec(line);
  assert.ok(m, "README باید «N پیکربندی» را بگوید: " + line);
  const got = Number(m[1].replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
  assert.strictEqual(got, want, `README ${got} پیکربندی می‌گوید ولی هارنس ${want}`);
  assert.strictEqual(want, 10, "۸ پیکربندی پایه + ۲ فشرده");
  // اگر پایتون در دسترس باشد، عدد واقعیِ CONFIGS هم سنجیده می‌شود (هارنس فقط stdlib را در سطح ماژول import می‌کند؛ بدون پایتون فقط مقایسهٔ بالا انجام می‌شود)
  for (const py of ["python3", "python"]) {
    const r = spawnSync(py, ["-B", "-c", "import sys; sys.path.insert(0, sys.argv[1]); import css_harness; print(len(css_harness.CONFIGS))", harnessDir], { encoding: "utf8", timeout: 30000, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });   // -B: بدون نوشتن __pycache__ در مخزن
    if (r.status === 0) { assert.strictEqual(Number(r.stdout.trim()), want, "تعداد واقعی CONFIGS با عدد ذکرشده در هارنس نمی‌خواند"); break; }
  }
};
