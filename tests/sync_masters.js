'use strict';
/**
 * scripts/sync_masters.js against a stand-in master database: a scratch database on the
 * same MySQL whose tbl_employee has only the master's 34 columns (no role columns), and a
 * copy of tbl_leaders. The portal side is the sandbox. Sandbox only.
 */
require('dotenv').config();
process.env.DB_NAME = process.env.SANDBOX_DB || 'yashpakk_rp_sandbox';
const SOURCE_DB = 'rp_sync_source_test';
process.env.SOURCE_DB_HOST = process.env.DB_HOST || 'localhost';
process.env.SOURCE_DB_PORT = process.env.DB_PORT || '3306';
process.env.SOURCE_DB_USER = process.env.DB_USER || 'root';
process.env.SOURCE_DB_PASS = process.env.DB_PASS || '';
process.env.SOURCE_DB_NAME = SOURCE_DB;

const { execFileSync } = require('child_process');
const path = require('path');
const db = require('../src/lib/db');
const mysql = require('mysql2/promise');
const config = require('../src/config');

// The master's tbl_employee, as it stands on the other server.
const MASTER_COLUMNS = [
  'emp_id', 'emp_code', 'name', 'birth_date', 'address', 'phone', 'email_id', 'password', 'plane_password',
  'father_name', 'company_id', 'profile_pic', 'joining_date', 'department_id', 'designation', 'role_id',
  'leader_id', 'reportto', 'alp_format_id', 'sangh_name', 'sangh_code', 'sangh2', 'emp_cat', 'vpn_number',
  'user_type', 'status', 'lp_post', 'sess_id', 'login_status', 'task_user', 'crm_user', 'added_date',
  'modify_date', 'last_login_date',
];

let pass = 0, fail = 0;
const check = (label, actual, expected) => {
  const ok = String(actual) === String(expected);
  ok ? pass++ : fail++;
  console.log(`${ok ? ' ok ' : 'FAIL'}  ${label}: ${actual}${ok ? '' : `  (expected ${expected})`}`);
};
const run = (...flags) => {
  try {
    return { ok: true, out: execFileSync(process.execPath, ['scripts/sync_masters.js', ...flags],
      { cwd: path.join(__dirname, '..'), env: process.env }).toString() };
  } catch (err) {
    return { ok: false, out: `${err.stdout || ''}${err.stderr || ''}` };
  }
};
const emp = (code) => db.first('SELECT * FROM tbl_employee WHERE emp_code = ?', [code]);

(async () => {
  const sandbox = (await db.first('SELECT DATABASE() d')).d;
  check('sandbox', sandbox, process.env.DB_NAME);

  /* ---------------------------------------------- a stand-in master database */
  // The member data has zero dates in it, as the PHP portals write them: copy it leniently.
  const raw = await mysql.createConnection({ ...config.db, dateStrings: true });
  await raw.query("SET SESSION sql_mode = ''");
  const setup = { run: (sql, params = []) => raw.query(sql, params) };
  await db.run(`DROP DATABASE IF EXISTS ${SOURCE_DB}`);
  await db.run(`CREATE DATABASE ${SOURCE_DB} DEFAULT CHARACTER SET latin1`);
  const cols = MASTER_COLUMNS.map((c) => `\`${c}\``).join(', ');
  await setup.run(`CREATE TABLE ${SOURCE_DB}.tbl_employee AS SELECT ${cols} FROM \`${sandbox}\`.tbl_employee`);
  await setup.run(`CREATE TABLE ${SOURCE_DB}.tbl_leaders LIKE \`${sandbox}\`.tbl_leaders`);
  await setup.run(`INSERT INTO ${SOURCE_DB}.tbl_leaders SELECT * FROM \`${sandbox}\`.tbl_leaders`);

  check('identical copies: nothing to change', /0 new, 0 changed/.test(run().out), true);

  // Pick people to change on the master.
  const withRole = await db.first(
    "SELECT emp_code FROM tbl_employee WHERE status = 0 AND TRIM(COALESCE(rp_creator_code,'')) <> '' AND emp_code LIKE 'M%' LIMIT 1");
  const other = await db.first(
    'SELECT emp_code, designation FROM tbl_employee WHERE status = 0 AND emp_code LIKE ? AND emp_code <> ? LIMIT 1', ['M%', withRole.emp_code]);
  const before = await emp(withRole.emp_code);
  const leaderCount = Number((await db.first('SELECT COUNT(*) n FROM tbl_leaders')).n);
  const maxId = Number((await db.first(`SELECT MAX(emp_id) m FROM ${SOURCE_DB}.tbl_employee`)).m);

  await setup.run(`UPDATE ${SOURCE_DB}.tbl_employee SET status = 2, modify_date = NOW() WHERE emp_code = ?`, [withRole.emp_code]);
  await setup.run(`UPDATE ${SOURCE_DB}.tbl_employee SET designation = 'Synced Designation Head' WHERE emp_code = ?`, [other.emp_code]);
  await setup.run(
    `INSERT INTO ${SOURCE_DB}.tbl_employee (emp_id, emp_code, name, designation, sangh_code, sangh_name, status, leader_id, reportto)
     VALUES (?, 'M99901', 'Sync Test Joiner', 'Trainee', 'DVS', 'Dakshta Vikas Sangh', 0, 'M00151', 'M00151')`, [maxId + 5000]);
  if (leaderCount) await setup.run(`DELETE FROM ${SOURCE_DB}.tbl_leaders LIMIT 1`);

  /* ---------------------------------------------------------------- dry run */
  const dry = run();
  check('dry run succeeds', dry.ok, true);
  check('...and reports 1 new, 2 changed', /1 new, 2 changed/.test(dry.out), true);
  check('...names the status change', dry.out.includes(`${withRole.emp_code}: status "0" -> "2"`), true);
  check('...says the role columns are never touched', /never touched: rp_approver_code, rp_approver_name, rp_creator_code/.test(dry.out), true);
  check('...writes nothing', `${(await emp(withRole.emp_code)).status}|${!!(await emp('M99901'))}`, '0|false');

  /* ------------------------------------------------------------------ apply */
  const applied = run('--apply');
  check('apply succeeds', applied.ok, true);
  const after = await emp(withRole.emp_code);
  check('a leaver on the master is a leaver here', after.status, 2);
  check('...and keeps the RP Creator set in the portal', `${after.rp_creator_code}|${after.rp_creator_name}`, `${before.rp_creator_code}|${before.rp_creator_name}`);
  check('...and its RP Approver', after.rp_approver_code, before.rp_approver_code);
  check('a changed designation comes across', (await emp(other.emp_code)).designation, 'Synced Designation Head');
  const joiner = await emp('M99901');
  check('a new joiner is added', `${joiner && joiner.name}|${joiner && joiner.status}|${joiner && joiner.leader_id}`, 'Sync Test Joiner|0|M00151');
  check('...keeping the master\'s emp_id', joiner && Number(joiner.emp_id), maxId + 5000);
  if (leaderCount) {
    check('tbl_leaders follows the master', (await db.first('SELECT COUNT(*) n FROM tbl_leaders')).n, leaderCount - 1);
  }
  check('a second run finds nothing to do', /0 new, 0 changed/.test(run().out), true);

  /* ------------------------------------------- a half-empty master is refused */
  await setup.run(`DELETE FROM ${SOURCE_DB}.tbl_employee WHERE emp_id % 3 <> 0`);
  const refused = run('--apply');
  check('a master with far fewer members is refused', `${refused.ok}|${/not syncing/.test(refused.out)}`, 'false|true');
  check('...and nothing changed', (await emp(other.emp_code)).designation, 'Synced Designation Head');

  /* --------------------------------------------- an unreachable master is refused */
  process.env.SOURCE_DB_NAME = 'rp_sync_no_such_db';
  check('an unreachable master fails without writing', run('--apply').ok, false);
  process.env.SOURCE_DB_NAME = SOURCE_DB;

  await db.run(`DROP DATABASE IF EXISTS ${SOURCE_DB}`);
  await raw.end();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(async (err) => { console.error(err); try { await db.run(`DROP DATABASE IF EXISTS ${SOURCE_DB}`); } catch (e) { /* ignore */ } process.exit(1); });
