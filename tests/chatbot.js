'use strict';
/**
 * The help chatbot's API (/api/chatbot/*) and the JSON answers it gets from the role
 * profile routes. Sandbox only.
 */
process.env.DB_NAME = process.env.SANDBOX_DB || 'yashpakk_rp_sandbox';

const http = require('http');
const { build, signIn, get, SESSIONS } = require('./smoke');
const db = require('../src/lib/db');

let pass = 0, fail = 0;
const check = (label, actual, expected) => {
  const ok = String(actual) === String(expected);
  ok ? pass++ : fail++;
  console.log(`${ok ? ' ok ' : 'FAIL'}  ${label}: ${actual}${ok ? '' : `  (expected ${expected})`}`);
};
function postJson(port, path, who, data, { token = 'test-token' } = {}) {
  const body = JSON.stringify(data);
  return new Promise((r) => {
    const req = http.request({ port, path, method: 'POST', headers: {
      'x-test-user': who, 'content-type': 'application/json', accept: 'application/json',
      'x-csrf-token': token, 'content-length': Buffer.byteLength(body) } },
    (res) => {
      let b = ''; res.on('data', (c) => (b += c));
      res.on('end', () => { let json = null; try { json = JSON.parse(b); } catch (e) { /* not JSON */ } r({ status: res.statusCode, json, body: b }); });
    });
    req.end(body);
  });
}

(async () => {
  check('sandbox', (await db.first('SELECT DATABASE() d')).d, process.env.DB_NAME);
  const app = build(); const server = app.listen(0); const port = server.address().port;

  const PSP = { code: 'MM008', name: 'LMS', isAdmin: true };
  const leader = await db.first(
    "SELECT rp_creator_code c FROM tbl_employee WHERE status = 0 AND TRIM(COALESCE(rp_creator_code,'')) <> '' AND rp_creator_code <> 'MM008' LIMIT 1");
  const LEAD = { code: leader.c, name: 'A leader', isAdmin: false };
  [PSP, LEAD].forEach(signIn);

  /* ---------------------------------------------------------- the widget */
  const home = await get(port, '/role-profiles', PSP.code);
  check('every page loads the chatbot script', home.body.includes('/js/chatbot.js'), true);
  check('...and carries the CSRF token for it', home.body.includes('<meta name="csrf-token" content="test-token">'), true);

  /* ------------------------------------------------------ who may call it */
  check('signed out: refused', (await postJson(port, '/api/chatbot/profiles/sanghs', 'nobody', {}, { token: '' })).status, 403);
  check('without the CSRF token: refused', (await postJson(port, '/api/chatbot/profiles/sanghs', PSP.code, {}, { token: 'wrong' })).status, 403);
  const leadSanghs = await postJson(port, '/api/chatbot/assignment/profiles', LEAD.code, { sangh_code: 'VSS' });
  check('a leader cannot use the admin assignment flow', leadSanghs.status, 403);

  /* ------------------------------------------------------------ manual search */
  const q = await postJson(port, '/api/chatbot/search', PSP.code, { question: 'how do I create a role profile', language: 'en' });
  check('manual search answers', `${q.status}|${!!(q.json && q.json.success)}`, '200|true');
  const qh = await postJson(port, '/api/chatbot/search', PSP.code, { question: 'role profile', language: 'hi' });
  check('...in Hindi too', qh.status, 200);
  check('an empty question is refused', (await postJson(port, '/api/chatbot/search', PSP.code, { question: '' })).status, 400);

  /* ------------------------------------------------------- read-only lookups */
  const sanghs = await postJson(port, '/api/chatbot/profiles/sanghs', PSP.code, {});
  check('admin gets sanghs', `${sanghs.status}|${!!(sanghs.json && sanghs.json.success)}`, '200|true');
  const designSanghs = await postJson(port, '/api/chatbot/designation/sanghs', PSP.code, {});
  check('designation sanghs', designSanghs.status, 200);

  const live = await db.first(
    "SELECT id, sangh_code FROM rp_role_profiles WHERE status = 'approved' AND program = 'psp' ORDER BY id LIMIT 1");
  for (const [url, body] of [
    ['/api/chatbot/profiles', { sangh_code: live.sangh_code }],
    ['/api/chatbot/profiles/members', { sangh_code: live.sangh_code }],
    ['/api/chatbot/profile/options', { sangh_code: live.sangh_code }],
    ['/api/chatbot/assignment/profiles', { sangh_code: live.sangh_code }],
    ['/api/chatbot/assignment/members', { profile_id: live.id }],
    ['/api/chatbot/unassignment/profiles', { sangh_code: live.sangh_code }],
    ['/api/chatbot/unassignment/members', { profile_id: live.id }],
  ]) {
    const r = await postJson(port, url, PSP.code, body);
    check(`${url.replace('/api/chatbot/', '')} answers JSON`, `${r.status < 500}|${!!r.json}`, 'true|true');
  }

  /* ------------------------------------------------------ assign and unassign */
  const free = await db.first(
    `SELECT e.emp_code FROM tbl_employee e WHERE e.status = 0 AND e.sangh_code = ? AND TRIM(e.name) <> ''
      AND NOT EXISTS (SELECT 1 FROM rp_role_profile_members m WHERE m.emp_code = e.emp_code) LIMIT 1`, [live.sangh_code]);
  if (free) {
    const a = await postJson(port, '/api/chatbot/assignment/submit', PSP.code, { profile_id: live.id, emp_codes: [free.emp_code] });
    check('admin assigns through the chatbot', `${a.status}|${a.json && a.json.success}`, '200|true');
    check('...the member is on the profile', !!(await db.first(
      'SELECT 1 x FROM rp_role_profile_members WHERE role_profile_id = ? AND emp_code = ?', [live.id, free.emp_code])), true);
    const again = await postJson(port, '/api/chatbot/assignment/submit', PSP.code, { profile_id: live.id, emp_codes: [free.emp_code] });
    check('...assigning them again is refused', again.json && again.json.success, false);
    const u = await postJson(port, '/api/chatbot/unassignment/submit', PSP.code, { profile_id: live.id, emp_codes: [free.emp_code] });
    check('admin unassigns through the chatbot', `${u.status}|${u.json && u.json.success}`, '200|true');
    check('...and they are off it', !!(await db.first(
      'SELECT 1 x FROM rp_role_profile_members WHERE role_profile_id = ? AND emp_code = ?', [live.id, free.emp_code])), false);
  }

  /* ------------------------------------------- JSON answers from the normal routes */
  const bad = await postJson(port, '/role-profiles/store', PSP.code, { action: 'draft' });
  check('store answers the chatbot in JSON', `${bad.status}|${bad.json && bad.json.success}`, '422|false');
  check('a normal form post still redirects', SESSIONS[PSP.code].flashError === undefined, true);

  /* ------------------------------------- updating a profile that already exists */
  const free2 = (await require('./smoke').freeDesignations(LEAD.code, LEAD.name))
    .find((d) => d.program === 'psp' || !d.program);
  if (free2) {
    const body = (mission, action) => ({
      sangh_code: free2.sangh_code, designation_name: free2.designation, mission, action,
      outcomes: ['Outcome one', 'Outcome two'],
      attribute: { 0: 'Leadership' }, attribute_weight: { 0: '100' },
      tech_skill: { 0: ['Mentoring'] }, tech_weight: { 0: ['100'] }, tech_outcomes: { 0: ['1'] },
      measure: {}, measure_from: '', assessment: {},
    });
    const made = await postJson(port, '/role-profiles/store', LEAD.code, body('First mission', 'draft'));
    check('a draft made through the chatbot', `${made.status}|${made.json && made.json.success}`, '200|true');
    const id = made.json && made.json.id;

    const ed = await postJson(port, '/api/chatbot/profile/editable', LEAD.code, { profile_id: id });
    check('its author may update it, as a draft', `${ed.json.canEdit}|${ed.json.mode}`, 'true|draft');
    const other = await postJson(port, '/api/chatbot/profile/editable', PSP.code, { profile_id: id });
    check('someone else may not update a draft', !!(other.json && other.json.canEdit), false);

    const up = await postJson(port, `/role-profiles/${id}/update`, LEAD.code, body('Updated mission', 'draft'));
    check('update answers the chatbot in JSON', `${up.status}|${up.json && up.json.success}|${up.json && up.json.url}`, `200|true|/role-profiles/${id}`);
    check('...and the content is replaced', (await db.first('SELECT mission FROM rp_role_profiles WHERE id = ?', [id])).mission, 'Updated mission');
    const bad = await postJson(port, `/role-profiles/${id}/update`, LEAD.code, { ...body('', 'submit'), attribute: {}, attribute_weight: {}, tech_skill: {}, tech_weight: {} });
    check('an invalid update is refused in JSON', `${bad.status}|${bad.json && bad.json.success}`, '422|false');
    const notMine = await postJson(port, `/role-profiles/${id}/update`, PSP.code, body('Hijack', 'draft'));
    check('...as is one by someone who may not edit', `${notMine.status}|${notMine.json && notMine.json.success}`, '422|false');

    const sub = await postJson(port, `/role-profiles/${id}/update`, LEAD.code, body('Updated mission', 'submit'));
    check('submitted through the update', sub.json && sub.json.success, true);
    const ed2 = await postJson(port, '/api/chatbot/profile/editable', LEAD.code, { profile_id: id });
    check('...it is now saved in place while it waits', ed2.json.mode, 'pending');

    /* ------------------------------------------- approve / reject with comments */
    const find = () => db.first('SELECT * FROM rp_role_profiles WHERE id = ?', [id]);
    const lastNote = async () => (await db.first(
      'SELECT note FROM rp_role_profile_history WHERE role_profile_id = ? ORDER BY id DESC LIMIT 1', [id])).note;
    const lastNotice = async (to) => (await db.first(
      'SELECT * FROM rp_notifications WHERE emp_code = ? AND role_profile_id = ? ORDER BY id DESC LIMIT 1', [to, id]));
    const waitingOn = async (who) => ((await postJson(port, '/api/chatbot/approvals', who, {})).json.profiles || [])
      .some((p) => Number(p.id) === Number(id));

    let first = await find();
    // The stage before the final one, when the author has an RP Approver.
    const APPROVER = first.status === 'pending_sevak' ? { code: first.rp_approver_code, name: 'RP Approver' } : PSP;
    if (APPROVER !== PSP) signIn(APPROVER);
    check('it is on the approver\'s waiting list', await waitingOn(APPROVER.code), true);
    check('...and not on the author\'s', await waitingOn(LEAD.code), false);
    const byAuthor = await postJson(port, `/role-profiles/${id}/decide`, LEAD.code, { action: 'approve' });
    check('the author cannot approve it', `${byAuthor.status}|${byAuthor.json && byAuthor.json.success}`, '422|false');

    const rej = await postJson(port, `/role-profiles/${id}/decide`, APPROVER.code, { action: 'reject', reject_reason: 'Weights need another look' });
    check('rejected through the chatbot', `${rej.status}|${rej.json && rej.json.success}`, '200|true');
    first = await find();
    check('...with the reason on the profile', `${first.status}|${first.reject_reason}`, 'rejected|Weights need another look');
    check('...and sent to the author', /Weights need another look/.test((await lastNotice(LEAD.code)).body), true);

    await postJson(port, `/role-profiles/${id}/update`, LEAD.code, body('Updated mission', 'submit'));
    const ok1 = await postJson(port, `/role-profiles/${id}/decide`, APPROVER.code, { action: 'approve', comment: 'Looks good to me' });
    check('approved with a comment', ok1.json && ok1.json.success, true);
    check('...the comment is in the history', /Comment: Looks good to me/.test(await lastNote()), true);
    check('...and reaches the author', /Looks good to me/.test((await lastNotice(LEAD.code)).body), true);

    if (APPROVER !== PSP) {
      check('then it waits on the PSP Approver', await waitingOn(PSP.code), true);
      const ok2 = await postJson(port, `/role-profiles/${id}/decide`, PSP.code, { action: 'approve', comment: 'Final: approved' });
      check('final approval with a comment', ok2.json && ok2.json.success, true);
      check('...the author hears the comment', /Final: approved/.test((await lastNotice(LEAD.code)).body), true);
    }
    check('it is approved', (await find()).status, 'approved');
    const again = await postJson(port, `/role-profiles/${id}/decide`, PSP.code, { action: 'approve' });
    check('deciding again is refused', `${again.status}|${again.json && again.json.message}`, '422|This profile is not waiting on you.');
    await db.run('DELETE FROM rp_role_profiles WHERE id = ?', [id]);
  }

  server.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
