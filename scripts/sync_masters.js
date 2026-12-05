'use strict';
/**
 * Bring the portal's copies of tbl_employee and tbl_leaders up to date from the master
 * database on the other server (SOURCE_DB_* in .env).
 *
 *   node scripts/sync_masters.js            dry run: says what would change, writes nothing
 *   node scripts/sync_masters.js --apply    makes the changes, in one transaction per table
 *   options:  --only=employee | --only=leaders     one table only
 *             --force                              skip the "source looks too small" guard
 *
 * tbl_employee — matched on emp_code:
 *  - every column the two tables share is copied from the source, EXCEPT the ones the
 *    portal owns: the role assignments (rp_approver_*, rp_creator_*, pracharak_*) are
 *    never touched, so roles set in the portal survive every sync. emp_id is not copied
 *    onto existing rows either (nothing in the portal depends on it).
 *  - someone new on the source is added; a change on the source (status, sangh,
 *    designation, leader_id, reportto, password …) is applied.
 *  - nobody is deleted. A row only the portal has is left as it is and reported.
 *
 * tbl_leaders — the portal only reads it, so the local copy is replaced by the source's
 * (shared columns only) whenever they differ.
 *
 * Safety: nothing is written if the source cannot be reached, lacks emp_code/status, or
 * returns far fewer rows than the portal already has (a half-loaded or wrong table) —
 * unless --force is given.
 *
 * Run it on a schedule, e.g. every 10 minutes:
 *   0,10,20,30,40,50 * * * * cd /path/to/role_profile_node && node scripts/sync_masters.js --apply >> logs/sync.log 2>&1
 */
require('dotenv').config();
const mysql = require('mysql2/promise');
const config = require('../src/config');

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const FORCE = args.includes('--force');
const ONLY = (args.find((a) => a.startsWith('--only=')) || '').split('=')[1] || '';

// Columns the portal writes itself; a sync must never overwrite them.
const PORTAL_OWNED = new Set([
  'rp_approver_code', 'rp_approver_name', 'rp_creator_code', 'rp_creator_name',
  'pracharak_code', 'pracharak_name', 'pracharak_email', 'pracharak_phone',
]);
// A source with fewer rows than this share of the portal's is treated as a bad read.
const MIN_SHARE = 0.5;

const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const say = (msg) => console.log(`[${stamp()}] ${msg}`);
const norm = (v) => (v === null || v === undefined ? null : String(v));

function sourceConfig() {
  const need = ['SOURCE_DB_HOST', 'SOURCE_DB_USER', 'SOURCE_DB_NAME'];
  const missing = need.filter((k) => !process.env[k]);
  if (missing.length) throw new Error(`set ${missing.join(', ')} in .env (see .env.example)`);
  return {
    host: process.env.SOURCE_DB_HOST,
    port: Number(process.env.SOURCE_DB_PORT || 3306),
    user: process.env.SOURCE_DB_USER,
    password: process.env.SOURCE_DB_PASS || '',
    database: process.env.SOURCE_DB_NAME,
  };
}

async function connect(cfg) {
  const conn = await mysql.createConnection({ ...cfg, dateStrings: true, charset: 'utf8mb4', connectTimeout: 15000 });
  // Copy values as they are (zero dates and all), the way the PHP portals write them.
  await conn.query("SET SESSION sql_mode = ''");
  return conn;
}

async function columnsOf(conn, table) {
  const [rows] = await conn.query(
    `SELECT column_name AS c, extra AS x FROM information_schema.columns
     WHERE table_schema = DATABASE() AND table_name = ? ORDER BY ordinal_position`, [table]);
  return rows.map((r) => ({ name: r.c || r.COLUMN_NAME, autoIncrement: /auto_increment/i.test(r.x || r.EXTRA || '') }));
}

/* ------------------------------------------------------------- tbl_employee */

async function syncEmployees(src, tgt) {
  const srcCols = (await columnsOf(src, 'tbl_employee')).map((c) => c.name);
  const tgtColInfo = await columnsOf(tgt, 'tbl_employee');
  const tgtCols = tgtColInfo.map((c) => c.name);
  if (!srcCols.length) throw new Error('the source has no tbl_employee');
  for (const must of ['emp_code', 'status']) {
    if (!srcCols.includes(must)) throw new Error(`the source tbl_employee has no ${must} column`);
  }

  const cols = srcCols.filter((c) => tgtCols.includes(c) && !PORTAL_OWNED.has(c) && c !== 'emp_id');
  const onlySource = srcCols.filter((c) => !tgtCols.includes(c));
  say(`tbl_employee: copying ${cols.length} columns${onlySource.length ? ` (source-only, ignored: ${onlySource.join(', ')})` : ''}`);
  say(`tbl_employee: never touched: ${[...PORTAL_OWNED].filter((c) => tgtCols.includes(c)).join(', ')}`
    + `${tgtCols.filter((c) => !srcCols.includes(c) && !PORTAL_OWNED.has(c)).length
      ? `, and portal-only ${tgtCols.filter((c) => !srcCols.includes(c) && !PORTAL_OWNED.has(c)).join(', ')}` : ''}`);

  const list = cols.map((c) => `\`${c}\``).join(', ');
  const [srcRows] = await src.query(`SELECT emp_id, ${list} FROM tbl_employee`);
  const [tgtRows] = await tgt.query(`SELECT emp_id, ${list} FROM tbl_employee`);

  // One source row per member code; a duplicated code is reported and its first row used.
  const source = new Map();
  const dupes = new Set();
  let blank = 0;
  for (const r of srcRows) {
    const code = String(r.emp_code || '').trim();
    if (!code) { blank++; continue; }
    if (source.has(code)) { dupes.add(code); continue; }
    source.set(code, r);
  }
  const local = new Map(tgtRows.map((r) => [String(r.emp_code || '').trim(), r]));

  if (!FORCE && local.size > 20 && source.size < local.size * MIN_SHARE) {
    throw new Error(`the source has only ${source.size} members against ${local.size} here — not syncing (use --force if that is right)`);
  }

  const inserts = [];
  const updates = [];
  let unchanged = 0;
  for (const [code, s] of source) {
    const l = local.get(code);
    if (!l) { inserts.push(s); continue; }
    const changed = cols.filter((c) => c !== 'emp_code' && norm(s[c]) !== norm(l[c]));
    if (changed.length) updates.push({ code, row: s, changed, before: l });
    else unchanged++;
  }
  const onlyLocal = [...local.keys()].filter((code) => code && !source.has(code));

  say(`tbl_employee: source ${source.size}, portal ${local.size} — ${inserts.length} new, ${updates.length} changed, `
    + `${unchanged} unchanged, ${onlyLocal.length} only in the portal (left as they are)`);
  if (dupes.size) say(`tbl_employee: duplicated codes on the source, first row used: ${[...dupes].slice(0, 10).join(', ')}`);
  if (blank) say(`tbl_employee: ${blank} source rows have no emp_code and were skipped`);
  for (const u of updates.slice(0, 15)) {
    say(`  ~ ${u.code}: ${u.changed.map((c) => `${c} ${JSON.stringify(norm(u.before[c]))} -> ${JSON.stringify(norm(u.row[c]))}`).join('; ')}`
      .slice(0, 400));
  }
  if (updates.length > 15) say(`  … and ${updates.length - 15} more changed`);
  for (const i of inserts.slice(0, 15)) say(`  + ${i.emp_code} ${i.name || ''} (status ${i.status})`);
  if (inserts.length > 15) say(`  … and ${inserts.length - 15} more new`);

  if (!APPLY || (!inserts.length && !updates.length)) return { inserts: inserts.length, updates: updates.length };

  // A new row keeps the source emp_id when that id is free here; otherwise it gets a new one.
  const idAuto = (tgtColInfo.find((c) => c.name === 'emp_id') || {}).autoIncrement;
  const usedIds = new Set(tgtRows.map((r) => String(r.emp_id)));
  await tgt.beginTransaction();
  try {
    for (const u of updates) {
      await tgt.query(
        `UPDATE tbl_employee SET ${u.changed.map((c) => `\`${c}\` = ?`).join(', ')} WHERE emp_code = ?`,
        [...u.changed.map((c) => u.row[c]), u.code]);
    }
    let skipped = 0;
    for (const s of inserts) {
      const keepId = s.emp_id != null && !usedIds.has(String(s.emp_id));
      if (!keepId && !idAuto) { skipped++; continue; }
      const insertCols = keepId ? ['emp_id', ...cols] : cols;
      await tgt.query(
        `INSERT INTO tbl_employee (${insertCols.map((c) => `\`${c}\``).join(', ')}) VALUES (${insertCols.map(() => '?').join(', ')})`,
        insertCols.map((c) => s[c]));
      if (keepId) usedIds.add(String(s.emp_id));
    }
    await tgt.commit();
    say(`tbl_employee: applied — ${updates.length} updated, ${inserts.length - skipped} added`
      + `${skipped ? `, ${skipped} not added (their emp_id is taken here and emp_id is not auto-increment)` : ''}`);
  } catch (err) {
    await tgt.rollback();
    throw err;
  }
  return { inserts: inserts.length, updates: updates.length };
}

/* -------------------------------------------------------------- tbl_leaders */

async function syncLeaders(src, tgt) {
  const srcCols = (await columnsOf(src, 'tbl_leaders')).map((c) => c.name);
  const tgtCols = (await columnsOf(tgt, 'tbl_leaders')).map((c) => c.name);
  if (!srcCols.length) { say('tbl_leaders: not on the source — skipped'); return; }
  if (!tgtCols.length) { say('tbl_leaders: not in the portal database — skipped'); return; }

  const cols = srcCols.filter((c) => tgtCols.includes(c));
  const list = cols.map((c) => `\`${c}\``).join(', ');
  const order = cols.includes('id') ? ' ORDER BY id' : '';
  const [srcRows] = await src.query(`SELECT ${list} FROM tbl_leaders${order}`);
  const [tgtRows] = await tgt.query(`SELECT ${list} FROM tbl_leaders${order}`);

  const key = (r) => JSON.stringify(cols.map((c) => norm(r[c])));
  const srcKeys = new Set(srcRows.map(key));
  const tgtKeys = new Set(tgtRows.map(key));
  const added = srcRows.filter((r) => !tgtKeys.has(key(r))).length;
  const removed = tgtRows.filter((r) => !srcKeys.has(key(r))).length;
  say(`tbl_leaders: source ${srcRows.length}, portal ${tgtRows.length} — ${added} rows new or changed, ${removed} gone or changed`);

  if (!added && !removed) return;
  if (!FORCE && tgtRows.length > 5 && srcRows.length < tgtRows.length * MIN_SHARE) {
    throw new Error(`the source has only ${srcRows.length} leaders against ${tgtRows.length} here — not syncing (use --force if that is right)`);
  }
  if (!APPLY) return;

  await tgt.beginTransaction();
  try {
    await tgt.query('DELETE FROM tbl_leaders');
    for (const r of srcRows) {
      await tgt.query(`INSERT INTO tbl_leaders (${list}) VALUES (${cols.map(() => '?').join(', ')})`, cols.map((c) => r[c]));
    }
    await tgt.commit();
    say(`tbl_leaders: applied — ${srcRows.length} rows`);
  } catch (err) {
    await tgt.rollback();
    throw err;
  }
}

async function main() {
  say(`${APPLY ? 'APPLY' : 'DRY RUN (nothing is written; add --apply)'} — source ${process.env.SOURCE_DB_HOST || '?'}/${process.env.SOURCE_DB_NAME || '?'}`
    + ` -> portal ${config.db.host}/${config.db.database}`);
  const src = await connect(sourceConfig());
  const tgt = await connect(config.db);
  try {
    if (!ONLY || ONLY === 'employee') await syncEmployees(src, tgt);
    if (!ONLY || ONLY === 'leaders') await syncLeaders(src, tgt);
  } finally {
    await src.end();
    await tgt.end();
  }
  say('done');
}

module.exports = { main, PORTAL_OWNED };
if (require.main === module) {
  main().then(() => process.exit(0)).catch((err) => { say(`FAILED: ${err.message}`); process.exit(1); });
}
