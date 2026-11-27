#!/usr/bin/env node
"use strict";
/*
 * print_css_audit.js — static audit of the CSS that print windows receive (PLAN.md item 48).
 *
 *   node tests/print_css_audit.js            # summary + line runs of <style id="appCss">
 *   node tests/print_css_audit.js --rules    # also list every rule that may match a print window
 *
 * Not part of the test suite (run.js only picks up test_*.js). Read-only: it changes no file.
 *
 * Every print window (printDoc, printSheets, openSlipWindow) copies the whole text of
 * <style id="appCss"> (APP_CSS_TEXT in client/js/print/forms.js). This tool answers:
 * "which of those rules can ever match an element of a print window?"
 *
 * Method (an over-approximation, so "never matches" is the safe claim; "may match" can be a false positive):
 *  1. Collect the source of the print-window builders: the window templates, renderSheet, the doc* builders,
 *     layoutApply/lyAssign/lyApply, the fit scripts, and, transitively, every top-level helper they call
 *     (except the on-screen UI helpers in SCREEN_ONLY, which never contribute print markup).
 *  2. Every identifier-like word in that source is a possible class/id name (plus the dynamic ones in EXTRA).
 *  3. A selector may match when every .class and #id it requires is in that word set
 *     (:not() ignored, :is()/:where()/:has() = any alternative). @font-face, :root, tag and attribute selectors always may match.
 */
const fs = require("fs");
const path = require("path");

const CLIENT = path.join(__dirname, "..", "client");
const JS = path.join(CLIENT, "js");

const ROOTS = [
  "printDoc", "printSheets", "openSlipWindow", "renderSheet", "rebuildDoc", "layoutApply",
  "SLIP_PAGE_CSS", "SLIP_FIT_JS", "formPageCss", "fitPageCss",
  "docNotice", "docReceipt", "docMehr", "docAdvance", "docGoods", "docSigChange", "docInsDeps", "docLife",
  "docLifeClaim", "docCheque", "docDeceased", "docCapital", "docService", "docEmdad", "docCancel",
  "docVefagh", "docVefaghCancel",
];
// Called from builder files but only render the on-screen app (lists, dialogs, Excel export); verified by reading them.
const SCREEN_ONLY = new Set([
  "showAlert", "showConfirm", "openDlg", "api", "$", "$$", "logLine", "LOGO_SRC", "currentCtx",
  "dcTable", "dcOpen", "dcMark", "dcList", "dcExport", "dcRender", "dcSave", "dcRecalc", "dlgField", "emptyMsg", "ico",
  "ensureXLSX", "xlsMoney", "xlsxMulti", "xlsxReady", "XLSX_SRC", "XLSX_FAIL_MSG", "xlsIsMoneyHeader",
  "computeRetireeRecord", "finalizeActive",
]);
// Class names built at run time that never appear literally: dSigs → " c"+Math.min(n,6); ids/classes of the window chrome.
const EXTRA = ["c1", "c2", "c3", "c4", "c5", "c6", "preview", "docRoot", "sheet-wrap", "pvMsg", "apChk"];

function readSources() {
  const files = fs.readdirSync(JS, { recursive: true }).filter((f) => f.endsWith(".js")).map((f) => f.split(path.sep).join("/"));
  const src = Object.fromEntries(files.map((f) => [f, fs.readFileSync(path.join(JS, f), "utf8")]));
  const defs = new Map();
  for (const [f, s] of Object.entries(src)) {
    for (const m of s.matchAll(/^(?:async\s+)?(?:function\s+([A-Za-z_$][\w$]*)|const\s+([A-Za-z_$][\w$]*)\s*=)/gm)) {
      const n = m[1] || m[2];
      if (!defs.has(n)) defs.set(n, []);
      defs.get(n).push({ file: f, at: m.index });
    }
  }
  return { src, defs };
}

// Source of a top-level definition: from its start to the next top-level statement.
function defBody(s, at) {
  const rest = s.slice(at);
  const m = /\n(?=(?:async\s+)?function\s|const\s|let\s|var\s|\$\(|\/\*|\/\/|[A-Za-z_$][\w$.]*\s*\()/.exec(rest.slice(1));
  return m ? rest.slice(0, m.index + 1) : rest;
}

function printWords() {
  const { src, defs } = readSources();
  const seen = new Set();
  const parts = [];
  const queue = [...ROOTS];
  while (queue.length) {
    const n = queue.shift();
    if (seen.has(n) || SCREEN_ONLY.has(n) || !defs.has(n)) continue;
    seen.add(n);
    for (const d of defs.get(n)) {
      const b = defBody(src[d.file], d.at);
      parts.push(b);
      for (const m of b.matchAll(/\b([A-Za-z_$][\w$]*)\s*[(`]/g)) if (defs.has(m[1])) queue.push(m[1]);
      for (const m of b.matchAll(/\b([A-Z][A-Z0-9_]{2,})\b/g)) if (defs.has(m[1])) queue.push(m[1]);
    }
  }
  const missing = ROOTS.filter((r) => !defs.has(r));
  if (missing.length) throw new Error("print builder not found (renamed?): " + missing.join(", "));
  const words = new Set(EXTRA);
  for (const p of parts) for (const m of p.matchAll(/[A-Za-z_][\w-]*/g)) { words.add(m[0]); for (const x of m[0].split("-")) words.add(x); }
  return { words, helpers: seen };
}

function appCss() {
  const html = fs.readFileSync(path.join(CLIENT, "payslip-online.html"), "utf8");
  const open = '<style id="appCss">';
  const a = html.indexOf(open);
  if (a < 0) throw new Error('<style id="appCss"> not found');
  const b = html.indexOf("</style>", a);
  return { css: html.slice(a + open.length, b), firstLine: html.slice(0, a).split("\n").length };
}

function splitTop(s) {
  const out = []; let depth = 0, cur = "";
  for (const ch of s) {
    if (ch === "(" || ch === "[") depth++;
    if (ch === ")" || ch === "]") depth--;
    if (ch === "," && !depth) { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

function mayMatch(sel, words) {
  let s = sel;
  for (let guard = 0; /:(not|is|where|has)\(/.test(s) && guard < 50; guard++) {
    s = s.replace(/:(not|is|where|has)\(([^()]*)\)/g, (m, kind, inner) =>
      kind === "not" ? "" : splitTop(inner).some((x) => mayMatch(x, words)) ? "" : ".__never__");
  }
  s = s.replace(/\[[^\]]*\]/g, "").replace(/::?[\w-]+(\([^)]*\))?/g, "");
  for (const m of s.matchAll(/[.#]([\w-]+)/g)) if (!words.has(m[1])) return false;
  return true;
}

// Top-level items of the sheet; @media/@supports keep their child rules.
function parseRules(cssText) {
  const css = cssText.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  const items = [];
  const walk = (s, off, parent) => {
    let i = 0;
    while (i < s.length) {
      while (i < s.length && /\s/.test(s[i])) i++;
      if (i >= s.length) break;
      const j = s.indexOf("{", i);
      if (j < 0) break;
      const pre = s.slice(i, j).trim();
      let depth = 1, k = j + 1;
      while (k < s.length && depth) { if (s[k] === "{") depth++; else if (s[k] === "}") depth--; k++; }
      const node = { sel: pre, start: off + i, end: off + k, bytes: k - i, kids: null };
      if (!parent && /^@(media|supports)/.test(pre)) { node.kids = []; walk(s.slice(j + 1, k - 1), off + j + 1, node); items.push(node); }
      else if (parent) parent.kids.push(node);
      else items.push(node);
      i = k;
    }
  };
  walk(css, 0, null);
  return { items, css };
}

function audit() {
  const { words, helpers } = printWords();
  const { css: raw, firstLine } = appCss();
  const { items, css } = parseRules(raw);
  const lineOf = (o) => css.slice(0, o).split("\n").length + firstLine - 1;
  const always = (sel) => sel.startsWith("@");
  let total = 0, hitBytes = 0, ruleCount = 0, hitCount = 0;
  const rows = [];
  for (const it of items) {
    const rules = it.kids ? it.kids : [it];
    const hits = [];
    for (const r of rules) {
      ruleCount++; total += r.bytes;
      if (always(r.sel) || splitTop(r.sel).some((x) => mayMatch(x, words))) { hitCount++; hitBytes += r.bytes; hits.push(r.sel); }
    }
    rows.push({ from: lineOf(it.start), to: lineOf(it.end), media: it.kids ? it.sel : "", hits });
  }
  return { rows, total, hitBytes, ruleCount, hitCount, rawBytes: Buffer.byteLength(raw), helpers: helpers.size };
}

if (require.main === module) {
  const r = audit();
  const pct = (a) => Math.round((100 * a) / r.total) + "%";
  console.log(`appCss: ${r.rawBytes} bytes, ${r.ruleCount} rules (${r.total} bytes without comments); print sources: ${r.helpers} builders/helpers`);
  console.log(`may match a print window: ${r.hitCount} rules, ${r.hitBytes} bytes (${pct(r.hitBytes)})`);
  console.log(`never match a print window: ${r.ruleCount - r.hitCount} rules, ${r.total - r.hitBytes} bytes (${pct(r.total - r.hitBytes)})`);
  console.log("\nContiguous runs in client/payslip-online.html (PRINT = at least one rule may match):");
  const runs = [];
  for (const row of r.rows) {
    const p = row.hits.length > 0;
    const last = runs[runs.length - 1];
    if (last && last.p === p) { last.to = row.to; last.hits.push(...row.hits.map((h) => (row.media ? row.media + " " : "") + h)); }
    else runs.push({ p, from: row.from, to: row.to, hits: row.hits.map((h) => (row.media ? row.media + " " : "") + h) });
  }
  for (const run of runs) console.log(`  ${run.p ? "PRINT" : "app  "} ${run.from}-${run.to}${run.p ? "  (" + run.hits.length + " rules)" : ""}`);
  if (process.argv.includes("--rules")) {
    console.log("\nRules that may match:");
    for (const run of runs) if (run.p) for (const h of run.hits) console.log(`  ${run.from}-${run.to}  ${h.replace(/\s+/g, " ").slice(0, 160)}`);
  }
}

module.exports = { audit, mayMatch, splitTop };
