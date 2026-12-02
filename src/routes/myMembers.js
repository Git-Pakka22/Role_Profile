'use strict';
const express = require('express');
const employee = require('../models/employee');
const mw = require('../middleware');

const router = express.Router();

router.get('/', mw.loggedIn, async (req, res) => {
  // Active members, then the open positions: rows still pointing at this leader whose
  // person is no longer active. Those are not members and are not counted as such.
  // Only member codes starting with T, M or C — the rest (test and placeholder codes) are left out.
  const rows = (await employee.membersLedBy(req.session.emp_code, req.session.emp_name || '', { includeOpen: true }))
    .filter((m) => /^[TMC]/i.test(String(m.emp_code || '').trim()));
  const members = rows.filter((m) => Number(m.is_active));
  // An open position is only worth listing when it says which position it is.
  const open = rows.filter((m) => !Number(m.is_active) && String(m.designation || '').trim() !== '');

  // The nav hides this page for someone with nobody under them; keep the URL consistent.
  if (!members.length) return res.redirect(await mw.landingUrl(req));

  const roles = { rp_approver: 0, rp_creator: 0, pracharak: 0 };
  for (const m of members) {
    for (const role of Object.keys(roles)) if (Number(m[`is_my_${role}`])) roles[role]++;
  }

  // Grouped by sangh code: a row with the code but no sangh name is still the same sangh.
  // Members with no sangh at all are not counted as a sangh of their own.
  const bySangh = {};
  for (const m of members) {
    const key = String(m.sangh_code || '').trim().toUpperCase() || String(m.sangh_name || '').trim();
    if (!key) continue;
    (bySangh[key] = bySangh[key] || []).push(m);
  }

  await res.page('my_members', {
    members, open, roles, bySangh,
    title: req.t('My Members — Pakka Role Profile'),
    pageTitle: req.t('My Members'),
    activeNav: 'my-members',
  });
});

module.exports = router;
