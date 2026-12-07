'use strict';
/**
 * A person's team, for the Team Members page and for who may read whose role profile.
 *
 *  - leaders:   who they report to — leader_id, reportto, and their RP Creator, RP Approver
 *               and Pracharak;
 *  - members:   the people they lead (anyone naming them in one of those columns);
 *  - teammates: everyone their leaders lead, and everyone sharing one of their sanghs —
 *               a sangh code in sangh_code or sangh2 on both rows (so it works both ways:
 *               whoever is in DVS sees the people with DVS in either column, and they them);
 *  - open:      positions in their own team whose holder is no longer active.
 *
 * Unlike "who do I lead" for writing role profiles (employee.membersLedBy, which keeps the
 * LDP sanghs to their RP Creator), a team is a team whatever the sangh: LDP included.
 * Only member codes starting with T, M or C count, as on the page.
 */
const db = require('../lib/db');
const employee = require('./employee');

const ACTIVE = employee.STATUS_ACTIVE;
// Only real member codes: M, T or C, then digits (not MM008, EM001 …) — see lib/scope.
const scope = require('../lib/scope');
const { isPersonCode } = scope;
const LEAD_COLUMNS = ['leader_id', 'reportto', 'rp_creator_code', 'rp_approver_code', 'pracharak_code'];
const FIELDS = 'emp_code, name, designation, sangh_code, sangh_name, sangh2, email_id, status, (status = ?) AS is_active';

const clean = (v) => String(v || '').trim();
const isPerson = (code) => isPersonCode(code);

/** Active people naming `code` as leader in any of the lead columns (LDP included). */
async function ledBy(code) {
  return (await db.query(
    `SELECT ${FIELDS} FROM tbl_employee
     WHERE status = ? AND emp_code <> ?
       AND (${LEAD_COLUMNS.map((c) => `TRIM(${c}) = ?`).join(' OR ')})
     ORDER BY name ASC`,
    [ACTIVE, ACTIVE, code, ...LEAD_COLUMNS.map(() => code)]
  )).filter((r) => isPerson(r.emp_code));
}

async function teamOf(code, name = '') {
  code = clean(code);
  const me = code ? await db.first(`SELECT ${FIELDS}, ${LEAD_COLUMNS.join(', ')} FROM tbl_employee WHERE emp_code = ? LIMIT 1`, [ACTIVE, code]) : null;
  if (!me) return { me: null, leaders: [], members: [], teammates: [], open: [] };
  // An account that is not a member (the Admin's MM008, say) has no team and is not listed.
  if (!isPerson(code)) return { me: null, leaders: [], members: [], teammates: [], open: [] };

  const leaderCodes = [...new Set(LEAD_COLUMNS.map((c) => clean(me[c])))]
    .filter((c) => c && c !== code && isPerson(c));
  const leaders = leaderCodes.length ? (await db.query(
    `SELECT ${FIELDS} FROM tbl_employee WHERE status = ? AND emp_code IN (?) ORDER BY name ASC`,
    [ACTIVE, ACTIVE, leaderCodes])) : [];

  const members = await ledBy(code);

  // Everyone the leaders lead, once, and not already listed.
  const seen = new Set([code, ...leaders.map((l) => l.emp_code), ...members.map((m) => m.emp_code)]);
  const teammates = [];
  for (const leader of leaders) {
    for (const row of await ledBy(leader.emp_code)) {
      if (seen.has(row.emp_code)) continue;
      seen.add(row.emp_code);
      teammates.push(row);
    }
  }
  // Everyone with one of this person's sangh codes in either sangh column.
  const sanghs = [...new Set([me.sangh_code, me.sangh2].map((v) => clean(v).toUpperCase()).filter(Boolean))];
  if (sanghs.length) {
    const mates = await db.query(
      `SELECT ${FIELDS} FROM tbl_employee
       WHERE status = ? AND emp_code <> ?
         AND (UPPER(TRIM(sangh_code)) IN (?) OR UPPER(TRIM(sangh2)) IN (?))`,
      [ACTIVE, ACTIVE, code, sanghs, sanghs]);
    for (const row of mates) {
      if (!isPerson(row.emp_code) || seen.has(row.emp_code)) continue;
      seen.add(row.emp_code);
      teammates.push(row);
    }
  }
  teammates.sort((a, b) => clean(a.name).localeCompare(clean(b.name)));

  // Open positions in one's own team, worked out as before (employee.membersLedBy) — but a
  // position somebody active now holds is filled, not open: the same designation held by an
  // active member in the same sangh, or by anyone on this team list.
  const leftBehind = (await employee.membersLedBy(code, name, { includeOpen: true }))
    .filter((r) => !Number(r.is_active) && isPerson(r.emp_code) && clean(r.designation) !== '');
  const key = (d) => clean(d).toUpperCase();
  const onList = new Set([me, ...leaders, ...members, ...teammates]
    .filter((r) => Number(r.is_active)).map((r) => key(r.designation)).filter(Boolean));
  const held = new Set();
  if (leftBehind.length) {
    const rows = await db.query(
      `SELECT DISTINCT UPPER(TRIM(designation)) AS d, UPPER(TRIM(sangh_code)) AS s FROM tbl_employee e
       WHERE status = ? AND ${scope.personCondition('e')} AND UPPER(TRIM(designation)) IN (?)`,
      [ACTIVE, [...new Set(leftBehind.map((r) => key(r.designation)))]]);
    for (const r of rows) held.add(`${r.s}|${r.d}`);
  }
  const open = leftBehind.filter((r) => !onList.has(key(r.designation))
    && !held.has(`${key(r.sangh_code)}|${key(r.designation)}`));

  return { me, leaders, members, teammates, open };
}

/** Every active code in someone's team, themselves included. */
async function codesOf(code) {
  const t = await teamOf(code);
  if (!t.me) return new Set();
  return new Set([clean(code), ...[...t.leaders, ...t.members, ...t.teammates].map((r) => r.emp_code)]);
}

/**
 * The role profile in force for each person: the live profile they are assigned to
 * (approved, or approved before and now being updated). One per person — the newest.
 */
async function liveProfiles(codes) {
  const list = [...new Set(codes.map(clean).filter(Boolean))];
  if (!list.length) return new Map();
  const rows = await db.query(
    `SELECT m.emp_code, p.id, TRIM(p.designation_name) AS designation
     FROM rp_role_profile_members m
     JOIN rp_role_profiles p ON p.id = m.role_profile_id
     WHERE m.emp_code IN (?) AND (p.status = 'approved' OR p.admin_action_at IS NOT NULL)
     ORDER BY p.id DESC`,
    [list]
  );
  const out = new Map();
  for (const r of rows) if (!out.has(r.emp_code)) out.set(r.emp_code, { id: r.id, designation: r.designation });
  return out;
}

/**
 * Resignations from the offboarding portal's database (same MySQL server, read only):
 * each person's latest one. Pending means the decision is still to be made; a withdrawn
 * resignation is not shown. If that database is missing or not readable, nobody is shown
 * as resigning — the page never fails over it.
 */
const OFFBOARDING_DB = String(process.env.OFFBOARDING_DB_NAME || 'offboarding_sg').trim();
let offboardingWarned = false;
async function resignations(codes) {
  const list = [...new Set(codes.map(clean).filter(Boolean))];
  const out = new Map();
  if (!list.length || !/^[A-Za-z0-9_]+$/.test(OFFBOARDING_DB)) return out;
  try {
    const rows = await db.query(
      `SELECT TRIM(employeeId) AS emp_code, status FROM \`${OFFBOARDING_DB}\`.resignations
       WHERE TRIM(employeeId) IN (?) ORDER BY id ASC`, [list]);
    for (const r of rows) out.set(r.emp_code, r.status);   // the latest wins
  } catch (err) {
    if (!offboardingWarned) {
      offboardingWarned = true;
      console.warn(`Resignations not shown: cannot read ${OFFBOARDING_DB}.resignations (${err.code || err.message}).`);
    }
    return new Map();
  }
  for (const [code, status] of out) {
  const normalizedStatus = String(status).trim().toLowerCase();

  if (!['pending', 'approved'].includes(normalizedStatus)) {
    out.delete(code);
    continue;
  }

  out.set(code, {
    status,
    pending: normalizedStatus === 'pending',
  });
}
  return out;
}

/**
 * Is this person a leader — named by at least one active member in one of the lead
 * columns (leader_id, reportto, RP Creator, RP Approver, Pracharak)? Leaders may pick any
 * sangh, their own or another function's, and read the live role profiles in it.
 */
async function isLeader(code) {
  code = clean(code);
  if (!code || !isPerson(code)) return false;
  const row = await db.first(
    `SELECT 1 AS yes FROM tbl_employee e
     WHERE e.status = ? AND e.emp_code <> ? AND ${scope.personCondition('e')}
       AND (${LEAD_COLUMNS.map((c) => `TRIM(e.${c}) = ?`).join(' OR ')})
     LIMIT 1`,
    [ACTIVE, code, ...LEAD_COLUMNS.map(() => code)]
  );
  return !!row;
}

/**
 * The sanghs a leader can pick from: every sangh with an active member, PSP and LDP alike —
 * the leader's own and the cross-functional ones.
 */
async function browsableSanghs() {
  return require('./roleProfile').allSanghs();
}

/** Active members of a sangh — by sangh_code or sangh2 — for a leader browsing it. */
async function sanghMembers(sanghCode) {
  const code = clean(sanghCode).toUpperCase();
  if (!code) return [];
  return db.query(
    `SELECT ${FIELDS} FROM tbl_employee e
     WHERE e.status = ? AND ${scope.personCondition('e')} AND TRIM(e.name) <> ''
       AND (UPPER(TRIM(e.sangh_code)) = ? OR UPPER(TRIM(e.sangh2)) = ?)
     ORDER BY TRIM(e.name) ASC`,
    [ACTIVE, ACTIVE, code, code]
  );
}

module.exports = { teamOf, codesOf, liveProfiles, resignations, isLeader, browsableSanghs, sanghMembers };
